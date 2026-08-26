import { Router } from "express";
import { ethers } from "ethers";
import { z } from "zod";
import { generateSalt } from "../codes";
import { readState, registryRead } from "../chain";
import { store } from "../store";

export const ownersRouter = Router();

const contactSchema = z
  .object({
    address: z.string().regex(/^0x[a-fA-F0-9]{40}$/, "invalid address"),
    phone: z
      .string()
      .trim()
      .regex(/^\+[1-9]\d{6,15}$/, "phone must be E.164, e.g. +15551234567")
      .optional(),
    email: z.string().trim().email("invalid email").optional(),
    signature: z.string().regex(/^0x[a-fA-F0-9]+$/, "invalid signature"),
  })
  .refine((v) => Boolean(v.phone || v.email), {
    message: "provide at least a phone number or an email address",
  });

/**
 * The exact message the Owner must sign to bind contact details to their address.
 * Without this, anyone could overwrite an Owner's contact info and redirect
 * their proof-of-life codes — so the signature is required, not optional.
 */
export function contactMessage(params: { address: string; phone?: string; email?: string }): string {
  return [
    "Todder — Bequest contact registration",
    "",
    "By signing, I confirm these are my contact details for proof-of-life checks.",
    `address: ${params.address.toLowerCase()}`,
    `phone: ${params.phone ?? "(none)"}`,
    `email: ${params.email ?? "(none)"}`,
  ].join("\n");
}

/** Message text the frontend needs before it can ask the wallet to sign. */
ownersRouter.get("/contact-message", (req, res) => {
  const address = String(req.query.address ?? "");
  if (!/^0x[a-fA-F0-9]{40}$/.test(address)) {
    return res.status(400).json({ error: "invalid or missing address" });
  }
  const phone = req.query.phone ? String(req.query.phone) : undefined;
  const email = req.query.email ? String(req.query.email) : undefined;
  return res.json({ message: contactMessage({ address, phone, email }) });
});

/**
 * Store contact details off-chain and return the commitment hash to pass to
 * `BequestRegistry.register(...)`. Plaintext contact info never touches the chain.
 */
ownersRouter.post("/contact", (req, res) => {
  const parsed = contactSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues.map((i) => i.message).join("; ") });
  }
  const { address, phone, email, signature } = parsed.data;

  let recovered: string;
  try {
    recovered = ethers.verifyMessage(contactMessage({ address, phone, email }), signature);
  } catch (err) {
    return res.status(400).json({ error: `could not verify signature: ${err}` });
  }

  if (recovered.toLowerCase() !== address.toLowerCase()) {
    return res.status(401).json({
      error: "signature does not match the claimed address",
      recovered,
    });
  }

  const existing = store.getOwner(address);
  const salt = existing?.salt ?? generateSalt();
  const contactHash = ethers.keccak256(
    ethers.toUtf8Bytes(`${phone ?? ""}|${email ?? ""}|${salt}`),
  );

  const record = store.upsertOwner({ address, phone, email, salt, contactHash });

  return res.json({
    address: record.address,
    contactHash: record.contactHash,
    channels: [phone ? "phone" : null, email ? "email" : null].filter(Boolean),
    singleChannelFallback: Boolean(phone) !== Boolean(email),
    hint: "pass contactHash as the final argument to BequestRegistry.register(...)",
  });
});

/** Combined off-chain + on-chain status for the dashboard. */
ownersRouter.get("/:address", async (req, res) => {
  const { address } = req.params;
  if (!/^0x[a-fA-F0-9]{40}$/.test(address)) {
    return res.status(400).json({ error: "invalid address" });
  }

  const record = store.getOwner(address);
  const state = await readState(address);

  let deadlines: { checkInDeadline: number; distributableAt: number } | undefined;
  if (registryRead) {
    try {
      const [checkInDeadline, distributableAt] = await registryRead.deadlinesOf(address);
      deadlines = { checkInDeadline: Number(checkInDeadline), distributableAt: Number(distributableAt) };
    } catch {
      deadlines = undefined;
    }
  }

  const pending = store.activeChallengeFor(address);

  return res.json({
    address: address.toLowerCase(),
    hasContactOnFile: Boolean(record),
    channels: record ? [record.phone ? "phone" : null, record.email ? "email" : null].filter(Boolean) : [],
    contactHash: record?.contactHash,
    state,
    deadlines,
    pendingVerification: pending
      ? { challengeId: pending.id, expiresAt: pending.expiresAt, reason: pending.reason, order: pending.order }
      : null,
  });
});
