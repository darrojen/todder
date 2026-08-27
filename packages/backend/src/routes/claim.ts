import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { canRelayClaims, ClaimRelayError, submitClaimFor } from "../chain";

export const claimRouter = Router();

// A relayed claim spends the relayer's gas, so cap how fast one address can ask.
const relayLimiter = rateLimit({
  windowMs: 10 * 60_000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "too many claim requests; try again later" },
});

const addressSchema = z.string().regex(/^0x[a-fA-F0-9]{40}$/, "invalid address");

const relaySchema = z.object({
  owner: addressSchema,
  // NATIVE (the zero address) is a valid asset, so no non-zero constraint here.
  asset: addressSchema,
  kin: addressSchema,
  // uint256 as a decimal string — JSON numbers can't hold it safely.
  deadline: z.string().regex(/^\d+$/, "deadline must be a unix-seconds integer"),
  signature: z.string().regex(/^0x[a-fA-F0-9]{130}$/, "signature must be 65 bytes of hex"),
});

/**
 * Gasless claim relay. The Kin signs an EIP-712 `Claim` off-chain (free) and the
 * relayer submits `claimFor`, paying the gas. The signature is verified ON-CHAIN
 * and funds go to the recovered Kin, so this endpoint can't move anyone's money —
 * it only broadcasts an authorisation the beneficiary already made. See
 * docs/TRUST_MODEL.md.
 */
claimRouter.post("/relay", relayLimiter, async (req, res) => {
  if (!canRelayClaims) {
    return res
      .status(503)
      .json({ error: "claim relay is not configured on this server (no relayer/vault)" });
  }

  const parsed = relaySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues.map((i) => i.message).join("; ") });
  }

  // Reject an already-expired deadline before touching the chain.
  if (Number(parsed.data.deadline) * 1000 < Date.now()) {
    return res.status(400).json({ error: "the signature has expired — sign a fresh claim" });
  }

  try {
    const result = await submitClaimFor(parsed.data);
    return res.json({ ok: true, ...result });
  } catch (err) {
    if (err instanceof ClaimRelayError) return res.status(400).json({ error: err.message });
    console.error("[claim] relay failed:", err);
    return res.status(500).json({ error: "internal error relaying claim" });
  }
});
