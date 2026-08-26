import { useEffect, useState } from "react";
import { useAccount } from "wagmi";
import { api, type InitiateResponse, type OwnerStatus } from "../lib/api";

/**
 * Two-factor proof-of-life entry. The phone half and the email half are entered
 * in separate boxes so it's visually obvious that neither channel alone is enough.
 */
export function Verify() {
  const { address, isConnected } = useAccount();

  const [status, setStatus] = useState<OwnerStatus>();
  const [challenge, setChallenge] = useState<InitiateResponse>();
  const [phonePart, setPhonePart] = useState("");
  const [emailPart, setEmailPart] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<{ txHash: string }>();

  useEffect(() => {
    if (!address) return;
    let cancelled = false;
    api
      .ownerStatus(address)
      .then((s) => !cancelled && setStatus(s))
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : String(err)));
    return () => {
      cancelled = true;
    };
  }, [address]);

  const singleChannel = challenge?.singleChannelFallback ?? status?.channels.length === 1;

  async function handleRequest() {
    if (!address) return;
    setBusy(true);
    setError(undefined);
    setResult(undefined);
    try {
      setChallenge(await api.initiate(address, "manual"));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmit() {
    if (!address) return;
    setBusy(true);
    setError(undefined);
    try {
      const res = await api.submit({
        challengeId: challenge?.challengeId,
        owner: address,
        phonePart: phonePart || undefined,
        emailPart: emailPart || undefined,
      });
      setResult({ txHash: res.txHash });
      setChallenge(undefined);
      setPhonePart("");
      setEmailPart("");
      setStatus(await api.ownerStatus(address));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  if (!isConnected) {
    return (
      <div className="panel mx-auto max-w-lg p-8 text-center">
        <h1 className="mb-2 text-2xl text-ink-50">Connect your wallet</h1>
        <p className="text-sm text-ink-300">Connect the wallet that owns the plan you're verifying.</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <header>
        <h1 className="text-3xl text-ink-50">Verify you're well</h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-300">
          A six-digit code is split across your channels: the first three digits go to your phone (voice call
          and SMS), the last three to your email. Enter both halves to reset your check-in timer.
        </p>
      </header>

      {status && (
        <div className="panel p-4 text-xs text-ink-300">
          <div className="flex justify-between">
            <span>Plan state</span>
            <span className="text-ink-50">{status.state}</span>
          </div>
          <div className="mt-1 flex justify-between">
            <span>Channels on file</span>
            <span className="text-ink-50">
              {status.channels.length ? status.channels.join(" + ") : "none — register contact details"}
            </span>
          </div>
          {status.pendingVerification && (
            <div className="mt-1 flex justify-between">
              <span>Pending code expires</span>
              <span className="text-ink-50">
                {new Date(status.pendingVerification.expiresAt).toLocaleTimeString()}
              </span>
            </div>
          )}
        </div>
      )}

      <section className="panel p-6">
        <button className="btn-ghost mb-5 w-full" onClick={handleRequest} disabled={busy}>
          {busy ? "Working…" : "Send me a new code"}
        </button>

        {challenge?.mock && (
          <div className="mb-5 rounded-md border border-brass-500/40 bg-brass-400/5 p-3 text-xs">
            <p className="mb-1 font-semibold text-brass-300">MOCK MODE — no messages were actually sent</p>
            <p className="text-ink-200">
              Full code <span className="mono text-brass-300">{challenge.mock.fullCode}</span> · phone half{" "}
              <span className="mono">{challenge.mock.parts.phone ?? "—"}</span> · email half{" "}
              <span className="mono">{challenge.mock.parts.email ?? "—"}</span>
            </p>
          </div>
        )}

        {challenge && !challenge.mock && (
          <ul className="mb-5 space-y-1 text-xs text-ink-300">
            {challenge.channels.map((c) => (
              <li key={c.kind}>
                {c.ok ? "✓" : "✗"} {c.kind} → {c.target} ({c.position})
              </li>
            ))}
          </ul>
        )}

        <div className={`grid gap-4 ${singleChannel ? "" : "sm:grid-cols-2"}`}>
          <div>
            <label className="label" htmlFor="phonePart">
              {singleChannel ? "Full code" : "From your phone"}
            </label>
            <input
              id="phonePart"
              className="field text-center font-mono text-lg tracking-[0.4em]"
              inputMode="numeric"
              maxLength={singleChannel ? 6 : 3}
              placeholder={singleChannel ? "000000" : "000"}
              value={phonePart}
              onChange={(e) => setPhonePart(e.target.value.replace(/\D/g, ""))}
            />
          </div>

          {!singleChannel && (
            <div>
              <label className="label" htmlFor="emailPart">
                From your email
              </label>
              <input
                id="emailPart"
                className="field text-center font-mono text-lg tracking-[0.4em]"
                inputMode="numeric"
                maxLength={3}
                placeholder="000"
                value={emailPart}
                onChange={(e) => setEmailPart(e.target.value.replace(/\D/g, ""))}
              />
            </div>
          )}
        </div>

        <button
          className="btn-primary mt-5 w-full py-3"
          onClick={handleSubmit}
          disabled={busy || (!phonePart && !emailPart)}
        >
          {busy ? "Verifying…" : "Submit code"}
        </button>

        {error && <p className="mt-3 text-sm text-crimson">{error}</p>}

        {result && (
          <div className="mt-4 rounded-md border border-sage-400/40 bg-sage-400/5 p-3 text-xs">
            <p className="font-semibold text-sage-400">Verified — your timer has been reset.</p>
            <p className="mono mt-1 break-all text-ink-300">tx {result.txHash}</p>
          </div>
        )}
      </section>

      <p className="text-xs leading-relaxed text-ink-500">
        Can't get a code? Your wallet's direct check-in on the dashboard always works and needs no phone,
        email, or relayer.
      </p>
    </div>
  );
}
