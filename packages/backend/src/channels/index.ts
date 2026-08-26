import { config, hasEmail, hasTwilio } from "../config";
import type { ChallengeChannel, OwnerRecord } from "../store";
import { MockChannel } from "./mock";
import { ResendEmailChannel } from "./email";
import { TwilioPhoneChannel } from "./twilio";
import type { DeliveryChannel } from "./types";

export type { DeliveryChannel, DeliveryPayload, DeliveryResult } from "./types";

/**
 * Pick the delivery channels for an Owner.
 *
 * Only the contact methods they actually registered are used, so a phone-only
 * or email-only Owner degrades gracefully to single-channel full-code delivery.
 * In MOCK_MODE every channel is a console logger.
 */
export function resolveChannels(owner: OwnerRecord): Array<{ channel: DeliveryChannel; target: string }> {
  const out: Array<{ channel: DeliveryChannel; target: string }> = [];

  if (owner.phone) {
    const useReal = !config.mockMode && hasTwilio;
    out.push({ channel: useReal ? new TwilioPhoneChannel() : new MockChannel("phone"), target: owner.phone });
  }

  if (owner.email) {
    const useReal = !config.mockMode && hasEmail;
    out.push({ channel: useReal ? new ResendEmailChannel() : new MockChannel("email"), target: owner.email });
  }

  return out;
}

export function describePosition(kind: ChallengeChannel, isFullCode: boolean): string {
  if (isFullCode) return "all 6 digits";
  return kind === "phone" ? "first 3 digits" : "last 3 digits";
}
