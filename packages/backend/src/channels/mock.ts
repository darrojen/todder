import type { ChallengeChannel } from "../store";
import type { DeliveryChannel, DeliveryPayload, DeliveryResult } from "./types";

/**
 * No-op channel used in MOCK_MODE. Logs loudly to the console so a demo can be
 * driven with no Twilio/Resend account at all.
 */
export class MockChannel implements DeliveryChannel {
  constructor(
    public readonly kind: ChallengeChannel,
    public readonly name = `mock-${kind}`,
  ) {}

  async send(target: string, payload: DeliveryPayload): Promise<DeliveryResult> {
    const label = payload.isFullCode ? "FULL CODE" : `code part (${payload.position})`;
    console.log(
      `\n  ┌─ [MOCK ${this.kind.toUpperCase()}] ────────────────────────────────\n` +
        `  │ to      : ${target}\n` +
        `  │ owner   : ${payload.ownerAddress}\n` +
        `  │ ${label.padEnd(8)}: ${payload.part}\n` +
        `  └──────────────────────────────────────────────────────\n`,
    );
    return { ok: true, detail: "mock delivery logged to console" };
  }
}
