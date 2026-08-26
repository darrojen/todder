import { useState } from "react";
import { Link } from "react-router-dom";
import { formatEther, parseEther } from "viem";
import {
  useAccount,
  useReadContract,
  useReadContracts,
  useWaitForTransactionReceipt,
  useWriteContract,
} from "wagmi";

import { Countdown } from "../components/Countdown";
import { StateBadge } from "../components/StateBadge";
import {
  NATIVE_ASSET,
  REGISTRY_ABI,
  REGISTRY_ADDRESS,
  VAULT_ABI,
  VAULT_ADDRESS,
  contractsConfigured,
} from "../contracts";
import { api } from "../lib/api";
import { bpsToPercent, formatDuration, shortAddress, stateName } from "../lib/format";

export function Dashboard() {
  const { address, isConnected } = useAccount();
  const [depositAmount, setDepositAmount] = useState("1");
  const [withdrawAmount, setWithdrawAmount] = useState("");
  const [codeStatus, setCodeStatus] = useState<string>();
  const [codeBusy, setCodeBusy] = useState(false);

  const enabled = Boolean(isConnected && address && contractsConfigured);
  const registry = { address: REGISTRY_ADDRESS, abi: REGISTRY_ABI } as const;
  const vault = { address: VAULT_ADDRESS, abi: VAULT_ABI } as const;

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
      <div className="panel mx-auto max-w-lg p-8 text-center">
        <h1 className="mb-2 text-2xl text-ink-50">Connect your wallet</h1>
        <p className="text-sm text-ink-300">Your dashboard is tied to your wallet address.</p>
      </div>
    );
  }

  if (!registered) {
    return (
      <div className="panel mx-auto max-w-lg p-8 text-center">
        <h1 className="mb-2 text-2xl text-ink-50">No plan yet</h1>
        <p className="mb-5 text-sm text-ink-300">
          This address has no Bequest plan. Create one to start escrowing assets.
        </p>
        <Link to="/register" className="btn-primary">
          Create a plan
        </Link>
      </div>
    );
  }

  const checkInDeadline = Number(deadlines?.[0] ?? 0);
  const distributableAt = Number(deadlines?.[1] ?? 0);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl text-ink-50">Your plan</h1>
          <p className="mono mt-1 text-ink-500">{address}</p>
        </div>
        <StateBadge state={state} />
      </header>

      {state === "Locked" && (
        <div className="panel border-amber-warn/40 bg-amber-warn/5 p-4">
          <h2 className="mb-1 text-sm font-semibold text-amber-warn">Your assets are frozen</h2>
          <p className="text-xs leading-relaxed text-ink-300">
            A check-in window elapsed. Withdrawals are blocked until you verify. Check in below — or complete
            the two-factor code — and everything returns to normal. If the countdown reaches zero, your Kin
            can claim.
          </p>
        </div>
      )}

      {state === "Distributable" && (
        <div className="panel border-crimson/40 bg-crimson/5 p-4">
          <h2 className="mb-1 text-sm font-semibold text-crimson">Distribution has opened</h2>
          <p className="text-xs leading-relaxed text-ink-300">
            The lock period expired without verification. Your Kin can now claim their shares. This state is
            final and cannot be reversed.
          </p>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        <div className="panel p-5">
          <Countdown target={checkInDeadline} label="Next check-in due" />
        </div>
        <div className="panel p-5">
          <Countdown target={distributableAt} label="Distribution opens" />
        </div>
        <div className="panel p-5">
          <div className="label mb-0">Escrowed (native)</div>
          <div className="font-display text-2xl tabular-nums text-ink-50">
            {formatEther(nativeBalance)} <span className="text-sm text-ink-400">HSK</span>
          </div>
          {plan && (
            <div className="mono mt-0.5 text-ink-500">
              every {formatDuration(Number(plan.checkInInterval))} · lock{" "}
              {formatDuration(Number(plan.lockPeriod))}
            </div>
          )}
        </div>
      </div>

      {/* ------------------------------------------------------- check-in */}
      <section className="panel p-6">
        <h2 className="mb-1 text-xl text-ink-50">Prove you're well</h2>
        <p className="mb-4 text-xs leading-relaxed text-ink-400">
          The direct check-in is signed by your own wallet and needs no relayer, phone, or email — it always
          works as long as you hold your keys.
        </p>

        <div className="flex flex-wrap gap-3">
          <button
            className="btn-primary"
            onClick={handleCheckIn}
            disabled={isPending || confirming || state === "Distributable"}
          >
            {isPending || confirming ? "Working…" : "I'm alive — check in now"}
          </button>
          <button className="btn-ghost" onClick={handleRequestCode} disabled={codeBusy}>
            {codeBusy ? "Sending…" : "Send me a 2FA code"}
          </button>
          <Link to="/verify" className="btn-ghost">
            Enter a code
          </Link>
        </div>

        {codeStatus && (
          <p className="mt-3 rounded-md border border-ink-700 bg-ink-850/60 p-3 text-xs text-ink-200">
            {codeStatus}
          </p>
        )}
      </section>

      {/* --------------------------------------------------------- assets */}
      <section className="panel p-6">
        <h2 className="mb-4 text-xl text-ink-50">Escrowed assets</h2>

        <div className="mb-5 space-y-2">
          {(assets ?? []).length === 0 && (
            <p className="text-sm text-ink-400">Nothing escrowed yet. Deposit below.</p>
          )}
          {(assets ?? []).map((asset, index) => {
            const balance = (assetBalances?.[index]?.result as bigint | undefined) ?? 0n;
            const isNative = asset.toLowerCase() === NATIVE_ASSET;
            return (
              <div
                key={asset}
                className="flex items-center justify-between rounded-md border border-ink-700 bg-ink-850/60 px-4 py-2.5"
              >
                <span className="text-sm text-ink-100">
                  {isNative ? "HSK (native)" : <span className="mono">{shortAddress(asset)}</span>}
                </span>
                <span className="tabular-nums text-ink-50">{formatEther(balance)}</span>
              </div>
            );
          })}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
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
                className="btn-ghost shrink-0"
                onClick={handleWithdraw}
                disabled={isPending || confirming || state !== "Active"}
                title={state !== "Active" ? "Withdrawals are frozen unless the plan is Active" : undefined}
              >
                Withdraw
              </button>
            </div>
            {state !== "Active" && (
              <p className="mt-1 text-[11px] text-amber-warn">Frozen — withdrawals need an Active plan.</p>
            )}
          </div>
        </div>

        {txError && <p className="mt-3 text-sm text-crimson">{txError.message}</p>}
      </section>

      {/* ------------------------------------------------------------ kin */}
      <section className="panel p-6">
        <h2 className="mb-4 text-xl text-ink-50">Beneficiaries</h2>
        <div className="space-y-2">
          {(kin ?? []).map((entry) => (
            <div
              key={entry.account}
              className="flex items-center justify-between rounded-md border border-ink-700 bg-ink-850/60 px-4 py-2.5"
            >
              <span className="mono text-ink-200">{entry.account}</span>
              <span className="text-sm font-medium text-brass-400">{bpsToPercent(entry.sharesBps)}</span>
            </div>
          ))}
        </div>
        <p className="mt-3 text-[11px] text-ink-500">
          Beneficiaries and timing can only be changed while the plan is Active.
        </p>
      </section>
    </div>
  );
}
