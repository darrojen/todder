import { randomUUID } from "crypto";
import { config } from "./config";
import { describePosition, resolveChannels } from "./channels";
import { codesMatch, generateCode, splitCode } from "./codes";
import { submitRelayerCheckIn } from "./chain";
import { store, type Challenge, type ChallengeChannel } from "./store";

export class VerificationError extends Error {
  constructor(
    message: string,
    public readonly status = 400,
  ) {
    super(message);
  }
}

export interface InitiateResult {
  challengeId: string;
  expiresAt: number;
  channels: Array<{ kind: ChallengeChannel; target: string; position: string; ok: boolean; detail?: string }>;
  singleChannelFallback: boolean;
  /** Only populated in MOCK_MODE so the flow is demoable without Twilio/Resend. */
  mock?: { fullCode: string; parts: Record<string, string | undefined> };
}

/** Mask a contact so responses never echo full phone numbers or emails. */
function mask(value: string): string {
  if (value.includes("@")) {
    const [user, domain] = value.split("@");
    const head = user.slice(0, 2);
    return `${head}${"*".repeat(Math.max(1, user.length - 2))}@${domain}`;
  }
  return `${"*".repeat(Math.max(0, value.length - 4))}${value.slice(-4)}`;
}

/**
 * Start a proof-of-life challenge: generate a 6-digit code, split it across the
 * Owner's registered channels, and deliver each half.
 */
export async function initiateVerification(
  ownerAddress: string,
  reason: Challenge["reason"] = "manual",
): Promise<InitiateResult> {
  const owner = store.getOwner(ownerAddress);
  if (!owner) {
    throw new VerificationError(
      "no contact details on file for this address — complete contact registration first",
      404,
    );
  }

  const targets = resolveChannels(owner);
  if (targets.length === 0) {
    throw new VerificationError("owner has no phone or email registered", 400);
  }

  const fullCode = generateCode();
  const kinds = targets.map((t) => t.channel.kind);
  const { parts, order } = splitCode(fullCode, kinds);
  const singleChannelFallback = targets.length === 1;

  const challenge: Challenge = {
    id: randomUUID(),
    owner: owner.address,
    parts,
    order,
    fullCode,
    createdAt: Date.now(),
    expiresAt: Date.now() + config.codeTtlMinutes * 60_000,
    attempts: 0,
    consumed: false,
    reason,
    deliveries: [],
  };

  const channels: InitiateResult["channels"] = [];
  for (const { channel, target } of targets) {
    const part = parts[channel.kind];
    if (!part) continue;

    const position = describePosition(channel.kind, singleChannelFallback);
    const result = await channel.send(target, {
      part,
      isFullCode: singleChannelFallback,
      position,
      ownerAddress: owner.address,
    });

    challenge.deliveries.push({
      channel: channel.kind,
      target: mask(target),
      ok: result.ok,
      detail: result.detail,
    });
    channels.push({
      kind: channel.kind,
      target: mask(target),
      position,
      ok: result.ok,
      detail: result.detail,
    });
  }

  if (!challenge.deliveries.some((d) => d.ok)) {
    throw new VerificationError("every delivery channel failed; code not issued", 502);
  }

  store.putChallenge(challenge);

  console.log(
    `[verify] challenge ${challenge.id} issued for ${owner.address} ` +
      `(${reason}, ${channels.length} channel(s), expires in ${config.codeTtlMinutes}m)`,
  );

  return {
    challengeId: challenge.id,
    expiresAt: challenge.expiresAt,
    channels,
    singleChannelFallback,
    ...(config.mockMode ? { mock: { fullCode, parts } } : {}),
  };
}

export interface SubmitResult {
  ok: true;
  txHash: string;
  owner: string;
}

/**
 * Validate a combined code and, on success, relay the check-in on-chain.
 */
export async function submitVerification(params: {
  challengeId?: string;
  owner?: string;
  code: string;
}): Promise<SubmitResult> {
  const challenge = params.challengeId
    ? store.getChallenge(params.challengeId)
    : params.owner
      ? store.activeChallengeFor(params.owner)
      : undefined;

  if (!challenge) throw new VerificationError("no pending verification found", 404);
  if (challenge.consumed) throw new VerificationError("this code was already used", 409);
  if (challenge.expiresAt <= Date.now()) {
    throw new VerificationError("this code has expired — request a new one", 410);
  }
  if (challenge.attempts >= config.maxCodeAttempts) {
    throw new VerificationError("too many incorrect attempts — request a new code", 429);
  }

  const submitted = params.code.replace(/\D/g, "");
  if (!codesMatch(submitted, challenge.fullCode)) {
    const attempts = challenge.attempts + 1;
    store.updateChallenge(challenge.id, { attempts });
    const remaining = Math.max(0, config.maxCodeAttempts - attempts);
    throw new VerificationError(
      `incorrect code — ${remaining} attempt${remaining === 1 ? "" : "s"} remaining`,
      401,
    );
  }

  // Consume before relaying so a slow/failed transaction can't be replayed.
  store.updateChallenge(challenge.id, { consumed: true });

  try {
    const { txHash } = await submitRelayerCheckIn(challenge.owner);
    console.log(`[verify] ${challenge.owner} verified; relayerCheckIn tx ${txHash}`);
    return { ok: true, txHash, owner: challenge.owner };
  } catch (err) {
    // Re-open the challenge: the code was correct, the chain call was the problem.
    store.updateChallenge(challenge.id, { consumed: false });
    throw new VerificationError(`code accepted but the on-chain check-in failed: ${err}`, 502);
  }
}
