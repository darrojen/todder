import { useEffect, useState } from "react";
import { useAccount } from "wagmi";
import { ConnectButton } from "../components/ConnectButton";
import { EmptyState } from "../components/EmptyState";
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
      <EmptyState
        title="Connect your wallet"
        body="Connect the wallet that owns the plan you're verifying."
        action={<ConnectButton />}
      />
    );
  }

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-gray-1000 sm:text-3xl">
          Verify you're well
        </h1>
        <p className="mt-2 text-[13px] leading-relaxed text-gray-900 sm:text-sm">
          A six-digit code is split across your channels: the first three digits go to your phone
          (voice call and SMS), the last three to your email. Enter both halves to reset your
          check-in timer.
        </p>
      </header>

      {status && (
        <div className="list">
          <StatusRow label="Plan state" value={status.state} />
          <StatusRow
            label="Channels on file"
            value={
              status.channels.length ? status.channels.join(" + ") : "none — register contact details"
            }
          />
          {status.pendingVerification && (
            <StatusRow
              label="Pending code expires"
              value={new Date(status.pendingVerification.expiresAt).toLocaleTimeString()}
            />
          )}
        </div>
      )}

      <section className="panel p-4 sm:p-6">
        <button className="btn-secondary mb-5 w-full" onClick={handleRequest} disabled={busy}>
          {busy ? "Working…" : "Send me a new code"}
        </button>

        {challenge?.mock && (
          <div className="mb-5 rounded-md border border-blue/30 bg-blue/[0.06] p-3">
            <p className="mb-2 font-mono text-[10px] tracking-[0.12em] text-blue uppercase">
              mock mode · no messages were sent
            </p>
            <p className="font-mono text-xs leading-relaxed text-gray-900">
              full <span className="text-gray-1000">{challenge.mock.fullCode}</span> · phone{" "}
              <span className="text-gray-1000">{challenge.mock.parts.phone ?? "—"}</span> · email{" "}
              <span className="text-gray-1000">{challenge.mock.parts.email ?? "—"}</span>
            </p>
          </div>
        )}

        {challenge && !challenge.mock && (
          <ul className="mb-5 space-y-1.5">
            {challenge.channels.map((c) => (
              <li key={c.kind} className="flex gap-2 font-mono text-xs text-gray-900">
                <span className={`shrink-0 ${c.ok ? "text-green" : "text-red"}`}>
                  {c.ok ? "✓" : "✗"}
                </span>
                {/* A long email address is the common case here — wrap it rather
                    than pushing the panel wider than the viewport. */}
                <span className="min-w-0 break-all">
                  {c.kind} → {c.target} ({c.position})
                </span>
              </li>
            ))}
          </ul>
        )}

        <div className={`grid gap-4 ${singleChannel ? "" : "grid-cols-2"}`}>
          <div>
            <label className="label" htmlFor="phonePart">
              {singleChannel ? "Full code" : "From your phone"}
            </label>
            <input
              id="phonePart"
              className="field h-14 text-center font-mono text-xl tracking-[0.35em] sm:h-14 sm:text-xl"
              inputMode="numeric"
              autoComplete="one-time-code"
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
                className="field h-14 text-center font-mono text-xl tracking-[0.35em] sm:h-14 sm:text-xl"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={3}
                placeholder="000"
                value={emailPart}
                onChange={(e) => setEmailPart(e.target.value.replace(/\D/g, ""))}
              />
            </div>
          )}
        </div>

        <button
          className="btn-primary mt-5 h-12 w-full sm:h-11"
          onClick={handleSubmit}
          disabled={busy || (!phonePart && !emailPart)}
        >
          {busy ? "Verifying…" : "Submit code"}
        </button>

        {error && <p className="mt-4 text-xs leading-relaxed text-red">{error}</p>}

        {result && (
          <div className="mt-4 rounded-md border border-green/30 bg-green/[0.06] p-3">
            <p className="text-xs font-medium text-green">Verified — your timer has been reset.</p>
            <p className="mt-1.5 font-mono text-[11px] break-all text-gray-600">
              tx {result.txHash}
            </p>
          </div>
        )}
      </section>

      <p className="text-xs leading-relaxed text-gray-600">
        Can't get a code? Your wallet's direct check-in on the dashboard always works and needs no
        phone, email, or relayer.
      </p>
    </div>
  );
}

function StatusRow({ label, value }: { label: string; value: string }) {
  /*
   * Wraps instead of truncating. These values are short prose ("none — register
   * contact details", "sms + email"), not addresses, so clipping them to fit a
   * 375px row hides the one thing the row exists to say.
   */
  return (
    <div className="row flex-wrap gap-y-1">
      <span className="text-xs text-gray-600">{label}</span>
      <span className="font-mono text-xs text-gray-1000">{value}</span>
    </div>
  );
}
