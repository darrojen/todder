import twilio from "twilio";
import { config } from "../config";
import type { ChallengeChannel } from "../store";
import type { DeliveryChannel, DeliveryPayload, DeliveryResult } from "./types";

/**
 * Phone channel: places a voice call that reads the digits aloud AND sends an
 * SMS with the same digits. Either one reaching the Owner is enough.
 */
export class TwilioPhoneChannel implements DeliveryChannel {
  readonly kind: ChallengeChannel = "phone";
  readonly name = "twilio-voice+sms";

  private client = twilio(config.twilio.accountSid, config.twilio.authToken);

  async send(target: string, payload: DeliveryPayload): Promise<DeliveryResult> {
    const spaced = payload.part.split("").join(", "); // "1, 2, 3" reads clearly
    const label = payload.isFullCode ? "verification code" : "partial verification code";

    const results = await Promise.allSettled([
      this.client.calls.create({
        to: target,
        from: config.twilio.fromNumber,
        twiml:
          `<Response>` +
          `<Pause length="1"/>` +
          `<Say voice="alice">This is a Todder proof of life check.</Say>` +
          `<Say voice="alice">Your ${label} is. ${spaced}.</Say>` +
          `<Pause length="1"/>` +
          `<Say voice="alice">Once more. ${spaced}.</Say>` +
          `<Say voice="alice">Enter it in the Todder app to confirm you are well. Goodbye.</Say>` +
          `</Response>`,
      }),
      this.client.messages.create({
        to: target,
        from: config.twilio.fromNumber,
        body:
          `Todder proof-of-life check.\n` +
          `Your ${label}: ${payload.part}\n` +
          (payload.isFullCode
            ? `Enter it in the app to confirm you're well.`
            : `Combine it with the part sent to your email, then enter both in the app.`),
      }),
    ]);

    const failures = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    if (failures.length === results.length) {
      return { ok: false, detail: failures.map((f) => String(f.reason)).join("; ") };
    }
    return {
      ok: true,
      detail: failures.length ? `partial: ${failures.length}/${results.length} failed` : "voice + sms sent",
    };
  }
}
