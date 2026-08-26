import { randomBytes, randomInt, timingSafeEqual } from "crypto";
import type { ChallengeChannel } from "./store";

export const CODE_LENGTH = 6;

/** Cryptographically random 6-digit code, zero-padded. */
export function generateCode(): string {
  return randomInt(0, 10 ** CODE_LENGTH)
    .toString()
    .padStart(CODE_LENGTH, "0");
}

export function generateSalt(): string {
  return randomBytes(16).toString("hex");
}

/**
 * Split a code across the available channels.
 *
 * Two channels  -> phone gets the first 3 digits, email the last 3. Neither
 *                  message alone is enough; that is the whole point of the
 *                  split — an attacker must compromise phone AND email.
 * One channel   -> that channel carries the full code (documented single-channel
 *                  fallback for owners who only registered one contact method).
 */
export function splitCode(
  code: string,
  channels: ChallengeChannel[],
): { parts: Record<ChallengeChannel, string | undefined>; order: ChallengeChannel[] } {
  const parts: Record<ChallengeChannel, string | undefined> = { phone: undefined, email: undefined };

  if (channels.length === 0) {
    throw new Error("at least one delivery channel is required");
  }

  if (channels.length === 1) {
    parts[channels[0]] = code;
    return { parts, order: [channels[0]] };
  }

  // Deterministic order so the UI can label the inputs correctly.
  const order: ChallengeChannel[] = ["phone", "email"];
  const half = Math.floor(CODE_LENGTH / 2);
  parts.phone = code.slice(0, half);
  parts.email = code.slice(half);
  return { parts, order };
}

/** Constant-time comparison so submissions can't be timed digit by digit. */
export function codesMatch(submitted: string, expected: string): boolean {
  const a = Buffer.from(submitted.trim());
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
