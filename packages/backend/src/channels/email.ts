import { config } from "../config";
import type { ChallengeChannel } from "../store";
import type { DeliveryChannel, DeliveryPayload, DeliveryResult } from "./types";

/**
 * Email channel via Resend's REST API (plain fetch — no extra SDK dependency).
 * Swap the endpoint/body for SendGrid or SES without touching anything else.
 */
export class ResendEmailChannel implements DeliveryChannel {
  readonly kind: ChallengeChannel = "email";
  readonly name = "resend";

  async send(target: string, payload: DeliveryPayload): Promise<DeliveryResult> {
    const label = payload.isFullCode ? "verification code" : "partial verification code";
    const instruction = payload.isFullCode
      ? "Enter this code in the Todder app to confirm you're well."
      : "Combine this with the digits sent to your phone, then enter the full code in the Todder app.";

    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.email.resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: config.email.from,
          to: [target],
          subject: "Todder — proof-of-life check",
          html:
            `<div style="font-family:system-ui,sans-serif;max-width:480px">` +
            `<h2 style="margin-bottom:4px">Proof-of-life check</h2>` +
            `<p style="color:#555">Your Bequest plan needs to know you're well.</p>` +
            `<p>Your ${label} (${payload.position}):</p>` +
            `<p style="font-size:32px;letter-spacing:8px;font-weight:700;margin:16px 0">${payload.part}</p>` +
            `<p style="color:#555">${instruction}</p>` +
            `<hr style="border:none;border-top:1px solid #eee;margin:24px 0"/>` +
            `<p style="color:#888;font-size:12px">Plan owner: ${payload.ownerAddress}</p>` +
            `<p style="color:#888;font-size:12px">If you didn't expect this, someone may be probing your ` +
            `plan — check in manually from the dashboard.</p>` +
            `</div>`,
        }),
      });

      if (!res.ok) {
        return { ok: false, detail: `resend ${res.status}: ${await res.text()}` };
      }
      return { ok: true, detail: "email sent" };
    } catch (err) {
      return { ok: false, detail: String(err) };
    }
  }
}
