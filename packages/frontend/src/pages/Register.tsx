import { useMemo, useState } from "react";
import { isAddress } from "viem";
import { useAccount, useSignMessage, useWaitForTransactionReceipt, useWriteContract } from "wagmi";
import { Link } from "react-router-dom";

import { Disclaimer } from "../components/Disclaimer";
import { REGISTRY_ABI, REGISTRY_ADDRESS, contractsConfigured } from "../contracts";
import { api } from "../lib/api";
import { INTERVAL_PRESETS, LOCK_PRESETS, formatDuration, percentToBps } from "../lib/format";
import { explorerTxUrl } from "../chains";

interface KinRow {
  address: string;
  percent: string;
}

export function Register() {
  const { address, isConnected, chainId } = useAccount();

  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [contactHash, setContactHash] = useState<string>();
  const [contactBusy, setContactBusy] = useState(false);
  const [contactError, setContactError] = useState<string>();

  const [interval, setInterval] = useState<number>(2_592_000); // 30 days
  const [lockPeriod, setLockPeriod] = useState<number>(604_800); // 7 days

  const [kin, setKin] = useState<KinRow[]>([
    { address: "", percent: "60" },
    { address: "", percent: "40" },
  ]);

  const { signMessageAsync } = useSignMessage();
  const { writeContractAsync, data: txHash, isPending: txPending, error: txError } = useWriteContract();
  const { isLoading: confirming, isSuccess: confirmed } = useWaitForTransactionReceipt({ hash: txHash });

  // ------------------------------------------------------------- validation

  const totalBps = useMemo(
    () => kin.reduce((sum, row) => sum + percentToBps(row.percent), 0),
    [kin],
  );

  const kinProblems = useMemo(() => {
    const problems: string[] = [];
    const seen = new Set<string>();

    kin.forEach((row, index) => {
      const label = `Beneficiary ${index + 1}`;
      if (!row.address.trim()) {
        problems.push(`${label}: address is required`);
      } else if (!isAddress(row.address.trim())) {
        problems.push(`${label}: not a valid address`);
      } else {
        const key = row.address.trim().toLowerCase();
        if (seen.has(key)) problems.push(`${label}: duplicate address`);
        seen.add(key);
        if (address && key === address.toLowerCase()) {
          problems.push(`${label}: you cannot name yourself as a beneficiary`);
        }
      }
      if (percentToBps(row.percent) <= 0) problems.push(`${label}: share must be greater than 0`);
    });

    if (totalBps !== 10_000) {
      problems.push(`Shares must total exactly 100% (currently ${(totalBps / 100).toFixed(2)}%)`);
    }
    return problems;
  }, [kin, totalBps, address]);

  const contactReady = Boolean(contactHash);
  const canSubmit =
    isConnected && contractsConfigured && contactReady && kinProblems.length === 0 && !txPending && !confirming;

  // ------------------------------------------------------------- handlers

  async function handleSaveContact() {
    if (!address) return;
    setContactError(undefined);

    if (!phone.trim() && !email.trim()) {
      setContactError("Provide a phone number, an email address, or both.");
      return;
    }

    setContactBusy(true);
    try {
      const payload = {
        address,
        phone: phone.trim() || undefined,
        email: email.trim() || undefined,
      };
      // The Owner signs their contact details so nobody else can bind (or later
      // overwrite) the contact info used to deliver their proof-of-life codes.
      const { message } = await api.contactMessage(payload);
      const signature = await signMessageAsync({ message });
      const saved = await api.saveContact({ ...payload, signature });
      setContactHash(saved.contactHash);
    } catch (err) {
      setContactError(err instanceof Error ? err.message : String(err));
    } finally {
      setContactBusy(false);
    }
  }

  async function handleRegister() {
    if (!contactHash) return;
    await writeContractAsync({
      address: REGISTRY_ADDRESS,
      abi: REGISTRY_ABI,
      functionName: "register",
      args: [
        BigInt(interval),
        BigInt(lockPeriod),
        kin.map((row) => row.address.trim() as `0x${string}`),
        kin.map((row) => percentToBps(row.percent)),
        contactHash as `0x${string}`,
      ],
    });
  }

  // ------------------------------------------------------------- render

  if (!isConnected) {
    return (
      <div className="panel mx-auto max-w-lg p-8 text-center">
        <h1 className="mb-2 text-2xl text-ink-50">Connect your wallet</h1>
        <p className="text-sm text-ink-300">
          Registering a plan binds it to your wallet address. Connect to continue.
        </p>
      </div>
    );
  }

  if (confirmed) {
    return (
      <div className="panel mx-auto max-w-lg p-8 text-center">
        <h1 className="mb-2 text-2xl text-ink-50">Your plan is active</h1>
        <p className="mb-4 text-sm text-ink-300">
          Your first check-in is due in {formatDuration(interval)}. Next: deposit assets from the dashboard.
        </p>
        {txHash && chainId && (
          <a
            className="mono mb-4 block text-brass-400 hover:underline"
            href={explorerTxUrl(chainId, txHash)}
            target="_blank"
            rel="noreferrer"
          >
            View transaction
          </a>
        )}
        <Link to="/dashboard" className="btn-primary">
          Go to dashboard
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <header>
        <h1 className="text-3xl text-ink-50">Create your plan</h1>
        <p className="mt-2 text-sm text-ink-300">
          Three things: how you'll prove you're alive, how long your assets stay frozen if you miss, and who
          inherits what.
        </p>
      </header>

      {/* -------------------------------------------------- step 1: contact */}
      <section className="panel p-6">
        <div className="mb-4 flex items-baseline gap-3">
          <span className="font-display text-2xl text-ink-700">1</span>
          <h2 className="text-xl text-ink-50">Contact details</h2>
          {contactReady && <span className="text-xs text-sage-400">saved ✓</span>}
        </div>

        <p className="mb-4 text-xs leading-relaxed text-ink-400">
          Your phone and email are stored off-chain by the verification service. Only a hash commitment goes
          on-chain — a public contract would leak these forever. Provide both to get the split two-factor
          code; provide one and it falls back to sending the full code to that single channel.
        </p>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="phone">
              Phone (E.164)
            </label>
            <input
              id="phone"
              className="field"
              placeholder="+15551234567"
              value={phone}
              onChange={(e) => {
                setPhone(e.target.value);
                setContactHash(undefined);
              }}
            />
            <p className="mt-1 text-[11px] text-ink-500">Receives a voice call and an SMS.</p>
          </div>
          <div>
            <label className="label" htmlFor="email">
              Email
            </label>
            <input
              id="email"
              className="field"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setContactHash(undefined);
              }}
            />
            <p className="mt-1 text-[11px] text-ink-500">Receives the other half of the code.</p>
          </div>
        </div>

        <div className="mt-4 flex items-center gap-3">
          <button className="btn-ghost" onClick={handleSaveContact} disabled={contactBusy}>
            {contactBusy ? "Waiting for signature…" : contactReady ? "Re-sign & update" : "Sign & save"}
          </button>
          {contactHash && <span className="mono truncate text-ink-500">hash {contactHash.slice(0, 18)}…</span>}
        </div>

        {contactError && <p className="mt-3 text-sm text-crimson">{contactError}</p>}
      </section>

      {/* ------------------------------------------------- step 2: schedule */}
      <section className="panel p-6">
        <div className="mb-4 flex items-baseline gap-3">
          <span className="font-display text-2xl text-ink-700">2</span>
          <h2 className="text-xl text-ink-50">Timing</h2>
        </div>

        <div className="grid gap-6 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="interval">
              Check-in interval
            </label>
            <select
              id="interval"
              className="field"
              value={interval}
              onChange={(e) => setInterval(Number(e.target.value))}
            >
              {INTERVAL_PRESETS.map((preset) => (
                <option key={preset.seconds} value={preset.seconds}>
                  {preset.label}
                </option>
              ))}
            </select>
            <p className="mt-1.5 text-[11px] leading-relaxed text-ink-500">
              How often you must prove you're well. Miss it and the vault freezes.
            </p>
          </div>

          <div>
            <label className="label" htmlFor="lock">
              Lock (grace) period
            </label>
            <select
              id="lock"
              className="field"
              value={lockPeriod}
              onChange={(e) => setLockPeriod(Number(e.target.value))}
            >
              {LOCK_PRESETS.map((preset) => (
                <option key={preset.seconds} value={preset.seconds}>
                  {preset.label}
                </option>
              ))}
            </select>
            <p className="mt-1.5 text-[11px] leading-relaxed text-ink-500">
              Your buffer after a miss. Verify within this window and everything resets.
            </p>
          </div>
        </div>

        <p className="mt-4 rounded-md border border-ink-700 bg-ink-850/60 p-3 text-xs leading-relaxed text-ink-300">
          Worst case, your Kin wait{" "}
          <strong className="text-ink-50">{formatDuration(interval + lockPeriod)}</strong> from your last
          check-in before they can claim. Choose a lock period long enough to survive a hospital stay or a
          lost phone.
        </p>
      </section>

      {/* ----------------------------------------------------- step 3: kin */}
      <section className="panel p-6">
        <div className="mb-4 flex items-baseline gap-3">
          <span className="font-display text-2xl text-ink-700">3</span>
          <h2 className="text-xl text-ink-50">Beneficiaries</h2>
          <span
            className={`ml-auto text-sm tabular-nums ${
              totalBps === 10_000 ? "text-sage-400" : "text-amber-warn"
            }`}
          >
            {(totalBps / 100).toFixed(2)}% / 100%
          </span>
        </div>

        <div className="space-y-3">
          {kin.map((row, index) => (
            <div key={index} className="flex gap-3">
              <input
                className="field flex-1"
                placeholder="0x… beneficiary wallet"
                value={row.address}
                onChange={(e) =>
                  setKin((rows) => rows.map((r, i) => (i === index ? { ...r, address: e.target.value } : r)))
                }
              />
              <div className="relative w-28">
                <input
                  className="field pr-7 text-right"
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  value={row.percent}
                  onChange={(e) =>
                    setKin((rows) => rows.map((r, i) => (i === index ? { ...r, percent: e.target.value } : r)))
                  }
                />
                <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm text-ink-500">
                  %
                </span>
              </div>
              <button
                className="btn-ghost px-3"
                onClick={() => setKin((rows) => rows.filter((_, i) => i !== index))}
                disabled={kin.length <= 1}
                aria-label={`Remove beneficiary ${index + 1}`}
              >
                ×
              </button>
            </div>
          ))}
        </div>

        <div className="mt-4 flex gap-3">
          <button
            className="btn-ghost"
            onClick={() => setKin((rows) => [...rows, { address: "", percent: "0" }])}
          >
            + Add beneficiary
          </button>
          <button
            className="btn-ghost"
            onClick={() =>
              setKin((rows) => {
                // Distribute evenly, pushing any rounding remainder onto the last row
                // so the total lands exactly on 100%.
                const each = Math.floor(10_000 / rows.length);
                const remainder = 10_000 - each * rows.length;
                return rows.map((r, i) => ({
                  ...r,
                  percent: ((each + (i === rows.length - 1 ? remainder : 0)) / 100).toString(),
                }));
              })
            }
          >
            Split evenly
          </button>
        </div>

        {kinProblems.length > 0 && (
          <ul className="mt-4 space-y-1 text-xs text-amber-warn">
            {kinProblems.map((problem) => (
              <li key={problem}>• {problem}</li>
            ))}
          </ul>
        )}
      </section>

      <Disclaimer />

      <div className="flex flex-col gap-3">
        <button className="btn-primary w-full py-3" onClick={handleRegister} disabled={!canSubmit}>
          {txPending
            ? "Confirm in your wallet…"
            : confirming
              ? "Registering…"
              : !contactReady
                ? "Save your contact details first"
                : "Register plan"}
        </button>
        {txError && <p className="text-sm text-crimson">{txError.message}</p>}
      </div>
    </div>
  );
}
