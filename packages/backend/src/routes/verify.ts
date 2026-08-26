import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { initiateVerification, submitVerification, VerificationError } from "../verification";

export const verifyRouter = Router();

// Brute-force protection on top of the per-challenge attempt counter.
const submitLimiter = rateLimit({
  windowMs: 10 * 60_000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "too many verification attempts from this address; try again later" },
});

const initiateLimiter = rateLimit({
  windowMs: 10 * 60_000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "too many code requests; try again later" },
});

const addressSchema = z.string().regex(/^0x[a-fA-F0-9]{40}$/, "invalid address");

const initiateSchema = z.object({
  owner: addressSchema,
  reason: z.enum(["manual", "scheduled", "escalation"]).optional(),
});

const submitSchema = z
  .object({
    challengeId: z.string().uuid().optional(),
    owner: addressSchema.optional(),
    // Accept either the full code or the two halves entered separately.
    code: z.string().optional(),
    phonePart: z.string().optional(),
    emailPart: z.string().optional(),
  })
  .refine((v) => Boolean(v.challengeId || v.owner), {
    message: "provide either challengeId or owner",
  })
  .refine((v) => Boolean(v.code || v.phonePart || v.emailPart), {
    message: "provide the code, or its phone/email parts",
  });

/** Issue a split proof-of-life code. */
verifyRouter.post("/initiate", initiateLimiter, async (req, res) => {
  const parsed = initiateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues.map((i) => i.message).join("; ") });
  }

  try {
    const result = await initiateVerification(parsed.data.owner, parsed.data.reason ?? "manual");
    return res.json(result);
  } catch (err) {
    if (err instanceof VerificationError) return res.status(err.status).json({ error: err.message });
    console.error("[verify] initiate failed:", err);
    return res.status(500).json({ error: "internal error issuing verification code" });
  }
});

/** Validate the combined code and relay the check-in on-chain. */
verifyRouter.post("/submit", submitLimiter, async (req, res) => {
  const parsed = submitSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues.map((i) => i.message).join("; ") });
  }
  const { challengeId, owner, code, phonePart, emailPart } = parsed.data;

  // Phone half always precedes the email half.
  const combined = (code ?? `${phonePart ?? ""}${emailPart ?? ""}`).replace(/\D/g, "");

  try {
    const result = await submitVerification({ challengeId, owner, code: combined });
    return res.json(result);
  } catch (err) {
    if (err instanceof VerificationError) return res.status(err.status).json({ error: err.message });
    console.error("[verify] submit failed:", err);
    return res.status(500).json({ error: "internal error verifying code" });
  }
});
