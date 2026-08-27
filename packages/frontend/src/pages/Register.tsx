import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { isAddress } from "viem";
import { useAccount, useSignMessage, useWaitForTransactionReceipt, useWriteContract } from "wagmi";
import { Link } from "react-router-dom";

import { ConnectButton } from "../components/ConnectButton";
import { Disclaimer } from "../components/Disclaimer";
import { EmptyState } from "../components/EmptyState";
import { REGISTRY_ABI } from "../contracts";
import { api } from "../lib/api";
import { INTERVAL_PRESETS, LOCK_PRESETS, formatDuration, percentToBps } from "../lib/format";
import { useContracts } from "../settings";
import { explorerTxUrl } from "../chains";

interface KinRow {
  address: string;
  percent: string;
}

export function Register() {
  const { address, isConnected, chainId } = useAccount();
  const contracts = useContracts();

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
    isConnected && contracts.configured && contactReady && kinProblems.length === 0 && !txPending && !confirming;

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
      address: contracts.registry.value as `0x${string}`,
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
      <EmptyState
        title="Connect your wallet"
        body="Registering a plan binds it to your wallet address. Connect to continue."
        action={<ConnectButton />}
      />
    );
  }

  if (confirmed) {
    return (
      <EmptyState
        title="Your plan is active"
        body={`Your first check-in is due in ${formatDuration(interval)}. Next: deposit assets from the dashboard.`}
        action={
          <div className="flex flex-col items-center gap-4">
            <Link to="/dashboard" className="btn-primary">
              Go to dashboard
            </Link>
            {txHash && chainId && (
              <a
                className="font-mono text-xs text-gray-600 underline decoration-gray-500 underline-offset-4 hover:text-gray-1000"
                href={explorerTxUrl(chainId, txHash)}
                target="_blank"
                rel="noreferrer"
              >
                View transaction ↗
              </a>
            )}
          </div>
        }
      />
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-gray-1000 sm:text-3xl">
          Create your plan
        </h1>
        <p className="mt-2 text-[13px] leading-relaxed text-gray-900 sm:text-sm">
          Three things: how you'll prove you're alive, how long your assets stay frozen if you miss,
          and who inherits what.
        </p>
      </header>

      {/* -------------------------------------------------- step 1: contact */}
      <Step
        index="01"
        title="Contact details"
        badge={contactReady ? <Saved /> : undefined}
        hint="Your phone and email are stored off-chain by the verification service. Only a hash commitment goes on-chain — a public contract would leak these forever. Provide both to get the split two-factor code; provide one and it falls back to sending the full code to that single channel."
      >
        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="phone">
              Phone (E.164)
            </label>
            <input
              id="phone"
              className="field font-mono"
              inputMode="tel"
              placeholder="+15551234567"
              value={phone}
              onChange={(e) => {
                setPhone(e.target.value);
                setContactHash(undefined);
              }}
            />
            <p className="mt-2 text-[11px] text-gray-600">Receives a voice call and an SMS.</p>
          </div>
          <div>
            <label className="label" htmlFor="email">
              Email
            </label>
            <input
              id="email"
              className="field"
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setContactHash(undefined);
              }}
            />
            <p className="mt-2 text-[11px] text-gray-600">Receives the other half of the code.</p>
          </div>
        </div>

        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center">
          <button className="btn-secondary" onClick={handleSaveContact} disabled={contactBusy}>
            {contactBusy ? "Waiting for signature…" : contactReady ? "Re-sign & update" : "Sign & save"}
          </button>
          {contactHash && (
            <span className="truncate font-mono text-[11px] text-gray-600">
              hash {contactHash.slice(0, 18)}…
            </span>
          )}
        </div>

        {contactError && <p className="mt-4 text-xs text-red">{contactError}</p>}
      </Step>

      {/* ------------------------------------------------- step 2: schedule */}
      <Step index="02" title="Timing">
        <div className="grid gap-5 sm:grid-cols-2">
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
            <p className="mt-2 text-[11px] leading-relaxed text-gray-600">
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
            <p className="mt-2 text-[11px] leading-relaxed text-gray-600">
              Your buffer after a miss. Verify within this window and everything resets.
            </p>
          </div>
        </div>

        <div className="mt-5 rounded-md border border-gray-200 bg-gray-100 p-3">
          <p className="text-xs leading-relaxed text-gray-900">
            Worst case, your Kin wait{" "}
            <strong className="font-mono text-gray-1000">
              {formatDuration(interval + lockPeriod)}
            </strong>{" "}
            from your last check-in before they can claim. Choose a lock period long enough to
            survive a hospital stay or a lost phone.
          </p>
        </div>
      </Step>

      {/* ----------------------------------------------------- step 3: kin */}
      <Step
        index="03"
        title="Beneficiaries"
        badge={
          <span
            className={`font-mono text-xs tabular-nums ${
              totalBps === 10_000 ? "text-green" : "text-amber"
            }`}
          >
            {(totalBps / 100).toFixed(2)}% / 100%
          </span>
        }
      >
        <div className="space-y-2">
          {kin.map((row, index) => (
            /*
             * Mobile wraps the address onto its own full-width line with the
             * share and remove control beneath it — three controls on one 375px
             * row leaves the address field unusably narrow. From `sm` up it
             * collapses back to a single row.
             */
            <div
              key={index}
              className="flex flex-wrap items-center gap-2 rounded-md border border-gray-200 p-2 sm:flex-nowrap sm:rounded-none sm:border-0 sm:p-0"
            >
              <input
                className="field w-full font-mono sm:w-auto sm:flex-1"
                placeholder="0x… beneficiary wallet"
                spellCheck={false}
                autoCapitalize="none"
                value={row.address}
                onChange={(e) =>
                  setKin((rows) => rows.map((r, i) => (i === index ? { ...r, address: e.target.value } : r)))
                }
              />
              <div className="relative w-28 shrink-0">
                <input
                  className="field pr-8 text-right font-mono"
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  aria-label={`Beneficiary ${index + 1} share`}
                  value={row.percent}
                  onChange={(e) =>
                    setKin((rows) => rows.map((r, i) => (i === index ? { ...r, percent: e.target.value } : r)))
                  }
                />
                <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 font-mono text-sm text-gray-600">
                  %
                </span>
              </div>
              <button
                className="btn-ghost w-11 shrink-0 px-0 sm:w-9"
                onClick={() => setKin((rows) => rows.filter((_, i) => i !== index))}
                disabled={kin.length <= 1}
                aria-label={`Remove beneficiary ${index + 1}`}
              >
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                  <path
                    d="M3 3l8 8m0-8l-8 8"
                    stroke="currentColor"
                    strokeWidth="1.4"
                    strokeLinecap="round"
                  />
                </svg>
              </button>
            </div>
          ))}
        </div>

        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <button
            className="btn-secondary"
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
          <ul className="mt-4 space-y-1.5">
            {kinProblems.map((problem) => (
              <li key={problem} className="flex gap-2 text-xs text-amber">
                <span className="font-mono text-gray-500 select-none">!</span>
                {problem}
              </li>
            ))}
          </ul>
        )}
      </Step>

      <Disclaimer />

      <div className="sticky bottom-0 -mx-4 border-t border-gray-200 bg-bg/90 px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] backdrop-blur-md sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none">
        <button className="btn-primary h-12 w-full sm:h-11" onClick={handleRegister} disabled={!canSubmit}>
          {txPending
            ? "Confirm in your wallet…"
            : confirming
              ? "Registering…"
              : !contactReady
                ? "Save your contact details first"
                : "Register plan"}
        </button>
        {txError && <p className="mt-3 text-xs leading-relaxed text-red">{txError.message}</p>}
      </div>
    </div>
  );
}

function Step({
  index,
  title,
  badge,
  hint,
  children,
}: {
  index: string;
  title: string;
  badge?: ReactNode;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section className="panel p-4 sm:p-6">
      <div className="mb-4 flex items-center gap-3">
        <span className="font-mono text-[11px] text-gray-500">{index}</span>
        <h2 className="text-sm font-medium text-gray-1000">{title}</h2>
        {badge && <span className="ml-auto">{badge}</span>}
      </div>
      {hint && <p className="mb-5 max-w-2xl text-xs leading-relaxed text-gray-600">{hint}</p>}
      {children}
    </section>
  );
}

function Saved() {
  return (
    <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-green">
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
        <path
          d="M2.5 6.5l2.5 2.5 4.5-5"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      saved
    </span>
  );
}
