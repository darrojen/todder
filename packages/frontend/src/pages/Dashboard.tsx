import { useState } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { formatEther, parseEther } from "viem";
import {
  useAccount,
  useReadContract,
  useReadContracts,
  useWaitForTransactionReceipt,
  useWriteContract,
} from "wagmi";

import { ConnectButton } from "../components/ConnectButton";
import { Countdown } from "../components/Countdown";
import { StateBadge } from "../components/StateBadge";
import { EmptyState } from "../components/EmptyState";
import { NATIVE_ASSET, REGISTRY_ABI, VAULT_ABI } from "../contracts";
import { api } from "../lib/api";
import {
  bpsToPercent,
  formatAmount,
  formatDuration,
  shortAddress,
  stateName,
} from "../lib/format";
import { useContracts } from "../settings";

export function Dashboard() {
  const { address, isConnected } = useAccount();
  const [depositAmount, setDepositAmount] = useState("1");
  const [withdrawAmount, setWithdrawAmount] = useState("");
  const [codeStatus, setCodeStatus] = useState<string>();
  const [codeBusy, setCodeBusy] = useState(false);
  const contracts = useContracts();

  const enabled = Boolean(isConnected && address && contracts.configured);
  const registry = { address: contracts.registry.value as `0x${string}`, abi: REGISTRY_ABI } as const;
  const vault = { address: contracts.vault.value as `0x${string}`, abi: VAULT_ABI } as const;

  const { data: rawState, refetch: refetchState } = useReadContract({
    ...registry,
    functionName: "previewState",
    args: address ? [address] : undefined,
    query: { enabled },
  });

  const { data: plan } = useReadContract({
    ...registry,
    functionName: "planOf",
    args: address ? [address] : undefined,
    query: { enabled },
  });

  const { data: deadlines, refetch: refetchDeadlines } = useReadContract({
    ...registry,
    functionName: "deadlinesOf",
    args: address ? [address] : undefined,
    query: { enabled },
  });

  const { data: kin } = useReadContract({
    ...registry,
    functionName: "kinOf",
    args: address ? [address] : undefined,
    query: { enabled },
  });

  const { data: assets } = useReadContract({
    ...vault,
    functionName: "assetsOf",
    args: address ? [address] : undefined,
    query: { enabled },
  });

  const { data: assetBalances, refetch: refetchBalances } = useReadContracts({
    contracts: (assets ?? []).map((asset) => ({
      ...vault,
      functionName: "balanceOf" as const,
      args: [address!, asset] as const,
    })),
    query: { enabled: enabled && Boolean(assets?.length) },
  });

  const { writeContractAsync, data: txHash, isPending, error: txError } = useWriteContract();
  const { isLoading: confirming } = useWaitForTransactionReceipt({
    hash: txHash,
    query: {
      // Refresh every derived view once a transaction lands.
      enabled: Boolean(txHash),
    },
  });

  const state = stateName(rawState as number | undefined);
  const registered = state !== "None";
  const nativeBalance = (assetBalances?.[0]?.result as bigint | undefined) ?? 0n;

  async function refreshAll() {
    await Promise.all([refetchState(), refetchDeadlines(), refetchBalances()]);
  }

  async function handleCheckIn() {
    await writeContractAsync({ ...registry, functionName: "checkIn" });
    await refreshAll();
  }

  async function handleDeposit() {
    await writeContractAsync({
      ...vault,
      functionName: "depositNative",
      value: parseEther(depositAmount || "0"),
    });
    await refreshAll();
  }

  async function handleWithdraw() {
    await writeContractAsync({
      ...vault,
      functionName: "withdraw",
      args: [NATIVE_ASSET, parseEther(withdrawAmount || "0")],
    });
    await refreshAll();
  }

  async function handleRequestCode() {
    if (!address) return;
    setCodeBusy(true);
    setCodeStatus(undefined);
    try {
      const result = await api.initiate(address, "manual");
      const where = result.channels.map((c) => `${c.kind} (${c.target})`).join(" + ");
      setCodeStatus(
        result.mock
          ? `MOCK MODE — code ${result.mock.fullCode} (phone ${result.mock.parts.phone ?? "—"} / email ${
              result.mock.parts.email ?? "—"
            }). Check the backend console too.`
          : `Code sent via ${where}. Enter it on the Verify page.`,
      );
    } catch (err) {
      setCodeStatus(err instanceof Error ? err.message : String(err));
    } finally {
      setCodeBusy(false);
    }
  }

  if (!isConnected) {
    return (
      <EmptyState
        title="Connect your wallet"
        body="Your dashboard is tied to your wallet address."
        action={<ConnectButton />}
      />
    );
  }

  if (!registered) {
    return (
      <EmptyState
        title="No plan yet"
        body="This address has no Bequest plan. Create one to start escrowing assets."
        action={
          <Link to="/register" className="btn-primary">
            Create a plan
          </Link>
        }
      />
    );
  }

  const checkInDeadline = Number(deadlines?.[0] ?? 0);
  const distributableAt = Number(deadlines?.[1] ?? 0);

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-gray-1000 sm:text-3xl">
            Your plan
          </h1>
          <p className="mt-1.5 truncate font-mono text-xs text-gray-600">{address}</p>
        </div>
        <StateBadge state={state} />
      </header>

      {state === "Locked" && (
        <Callout tone="amber" title="Your assets are frozen">
          A check-in window elapsed. Withdrawals are blocked until you verify. Check in below — or
          complete the two-factor code — and everything returns to normal. If the countdown reaches
          zero, your Kin can claim.
        </Callout>
      )}

      {state === "Distributable" && (
        <Callout tone="red" title="Distribution has opened">
          The lock period expired without verification. Your Kin can now claim their shares. This
          state is final and cannot be reversed.
        </Callout>
      )}

      {/* ---------------------------------------------------------- metrics */}
      <div className="grid gap-px overflow-hidden rounded-lg border border-gray-200 bg-gray-200 sm:grid-cols-3">
        <div className="bg-surface p-4 sm:p-5">
          <Countdown target={checkInDeadline} label="Next check-in due" />
        </div>
        <div className="bg-surface p-4 sm:p-5">
          <Countdown target={distributableAt} label="Distribution opens" />
        </div>
        <div className="bg-surface p-4 sm:p-5">
          <div className="eyebrow">Escrowed (native)</div>
          {/* `break-all` so a long amount wraps inside the tile instead of
              stretching the grid column past the viewport. */}
          <div
            className="mt-1.5 font-mono text-xl break-all tabular-nums text-gray-1000 sm:text-2xl"
            title={`${formatEther(nativeBalance)} HSK`}
          >
            {formatAmount(nativeBalance)} <span className="text-sm text-gray-600">HSK</span>
          </div>
          {plan && (
            <div className="mt-1 font-mono text-[11px] text-gray-600">
              every {formatDuration(Number(plan.checkInInterval))} · lock{" "}
              {formatDuration(Number(plan.lockPeriod))}
            </div>
          )}
        </div>
      </div>

      {/* --------------------------------------------------------- check-in */}
      <Section
        title="Prove you're well"
        hint="The direct check-in is signed by your own wallet and needs no relayer, phone, or email — it always works as long as you hold your keys."
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <button
            className="btn-primary"
            onClick={handleCheckIn}
            disabled={isPending || confirming || state === "Distributable"}
          >
            {isPending || confirming ? "Working…" : "I'm alive — check in now"}
          </button>
          <button className="btn-secondary" onClick={handleRequestCode} disabled={codeBusy}>
            {codeBusy ? "Sending…" : "Send me a 2FA code"}
          </button>
          <Link to="/verify" className="btn-ghost">
            Enter a code
          </Link>
        </div>

        {codeStatus && (
          <p className="mt-4 rounded-md border border-gray-200 bg-gray-100 p-3 font-mono text-xs leading-relaxed break-all text-gray-900">
            {codeStatus}
          </p>
        )}
      </Section>

      {/* ----------------------------------------------------------- assets */}
      <Section title="Escrowed assets">
        {(assets ?? []).length === 0 ? (
          <p className="text-sm text-gray-600">Nothing escrowed yet. Deposit below.</p>
        ) : (
          <div className="list">
            {(assets ?? []).map((asset, index) => {
              const balance = (assetBalances?.[index]?.result as bigint | undefined) ?? 0n;
              const isNative = asset.toLowerCase() === NATIVE_ASSET;
              return (
                <div key={asset} className="row">
                  <span className="min-w-0 truncate text-sm text-gray-1000">
                    {isNative ? (
                      "HSK (native)"
                    ) : (
                      <span className="font-mono text-xs">{shortAddress(asset)}</span>
                    )}
                  </span>
                  <span className="shrink-0 font-mono text-sm tabular-nums text-gray-1000" title={formatEther(balance)}>
                    {formatAmount(balance)}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        <div className="mt-6 grid gap-5 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="deposit">
              Deposit HSK
            </label>
            <div className="flex gap-2">
              <input
                id="deposit"
                className="field"
                type="number"
                min="0"
                step="0.01"
                value={depositAmount}
                onChange={(e) => setDepositAmount(e.target.value)}
              />
              <button
                className="btn-primary shrink-0"
                onClick={handleDeposit}
                disabled={isPending || confirming || state === "Distributable"}
              >
                Deposit
              </button>
            </div>
          </div>

          <div>
            <label className="label" htmlFor="withdraw">
              Withdraw HSK
            </label>
            <div className="flex gap-2">
              <input
                id="withdraw"
                className="field"
                type="number"
                min="0"
                step="0.01"
                placeholder="0.0"
                value={withdrawAmount}
                onChange={(e) => setWithdrawAmount(e.target.value)}
              />
              <button
                className="btn-secondary shrink-0"
                onClick={handleWithdraw}
                disabled={isPending || confirming || state !== "Active"}
                title={
                  state !== "Active" ? "Withdrawals are frozen unless the plan is Active" : undefined
                }
              >
                Withdraw
              </button>
            </div>
            {state !== "Active" && (
              <p className="mt-2 text-[11px] text-amber">
                Frozen — withdrawals need an Active plan.
              </p>
            )}
          </div>
        </div>

        {txError && <p className="mt-4 text-xs leading-relaxed text-red">{txError.message}</p>}
      </Section>

      {/* -------------------------------------------------------------- kin */}
      <Section
        title="Beneficiaries"
        hint="Beneficiaries and timing can only be changed while the plan is Active."
      >
        <div className="list">
          {(kin ?? []).map((entry) => (
            <div key={entry.account} className="row">
              <span className="min-w-0 truncate font-mono text-xs text-gray-900">
                {entry.account}
              </span>
              <span className="shrink-0 font-mono text-sm tabular-nums text-gray-1000">
                {bpsToPercent(entry.sharesBps)}
              </span>
            </div>
          ))}
        </div>
      </Section>
    </div>
  );
}

function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section>
      <div className="mb-4">
        <h2 className="text-sm font-medium text-gray-1000">{title}</h2>
        {hint && <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-gray-600">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

const TONES = {
  amber: "border-amber/25 bg-amber/[0.04] text-amber",
  red: "border-red/25 bg-red/[0.04] text-red",
} as const;

function Callout({
  tone,
  title,
  children,
}: {
  tone: keyof typeof TONES;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className={`rounded-lg border p-4 ${TONES[tone]}`}>
      <h2 className="mb-1.5 text-sm font-medium">{title}</h2>
      <p className="text-xs leading-relaxed text-gray-900">{children}</p>
    </div>
  );
}
