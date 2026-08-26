import type { ChallengeChannel } from "../store";

export interface DeliveryPayload {
  /** The digits this channel is responsible for delivering. */
  part: string;
  /** True when this channel carries the entire code (single-channel fallback). */
  isFullCode: boolean;
  /** Human-readable position, e.g. "first 3 digits". */
  position: string;
  ownerAddress: string;
}

export interface DeliveryResult {
  ok: boolean;
  detail?: string;
}

/**
 * A pluggable verification channel. Adding a new delivery method (Telegram,
 * push, physical mail) means implementing this interface and registering it in
 * `resolveChannels` — nothing else in the system needs to change.
 */
export interface DeliveryChannel {
  readonly kind: ChallengeChannel;
  readonly name: string;
  send(target: string, payload: DeliveryPayload): Promise<DeliveryResult>;
}
