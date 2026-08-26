import { useState } from "react";
import { isAddress, formatEther } from "viem";
import { useAccount, useReadContract, useReadContracts, useWaitForTransactionReceipt, useWriteContract } from "wagmi";

import { StateBadge } from "../components/StateBadge";
import {
  NATIVE_ASSET,
  REGISTRY_ABI,
  REGISTRY_ADDRESS,
  VAULT_ABI,
  VAULT_ADDRESS,
  contractsConfigured,
} from "../contracts";
import { bpsToPercent, shortAddress, stateName } from "../lib/format";

/**
 * Kin-facing portal. A beneficiary pastes the Owner's address, sees their share
 * and what's claimable, and claims each asset independently.
 */
export function Claim() {
  const { address, isConnected } = useAccount();
  const [ownerInput, setOwnerInput] = useState("");

  const owner = isAddress(ownerInput.trim()) ? (ownerInput.trim() as `0x${string}`) : undefined;
  const enabled = Boolean(owner && address && contractsConfigured);

  const registry = { address: REGISTRY_ADDRESS, abi: REGISTRY_ABI } as const;
  const vault = { address: VAULT_ADDRESS, abi: VAULT_ABI } as const;

  const { data: rawState } = useReadContract({
    ...registry,
    functionName: "previewState",
    args: owner ? [owner] : undefined,
    query: { enabled },
  });

  const { data: shareBps } = useReadContract({
    ...registry,
    functionName: "sharesOf",
    args: owner && address ? [owner, address] : undefined,
    query: { enabled },
  });

  const { data: assets } = useReadContract({
    ...vault,
    functionName: "assetsOf",
    args: owner ? [owner] : undefined,
    query: { enabled },
  });

  const { data: claimables, refetch: refetchClaimables } = useReadContracts({
    contracts: (assets ?? []).flatMap((asset) => [
      { ...vault, functionName: "claimableOf" as const, args: [owner!, asset, address!] as const },
      { ...vault, functionName: "claimed" as const, args: [owner!, asset, address!] as const },
    ]),
    query: { enabled: enabled && Boolean(assets?.length) },
  });

  const { writeContractAsync, data: txHash, isPending, error: txError } = useWriteContract();
  const { isLoading: confirming } = useWaitForTransactionReceipt({ hash: txHash });

  const state = stateName(rawState as number | undefined);
  const isKin = Number(shareBps ?? 0) > 0;

  async function handleClaim(asset: `0x${string}`) {
    if (!owner) return;
    await writeContractAsync({ ...vault, functionName: "claim", args: [owner, asset] });
    await refetchClaimables();
  }

  async function handleClaimAll() {
    if (!owner) return;
    await writeContractAsync({ ...vault, functionName: "claimAll", args: [owner] });
    await refetchClaimables();
  }

  if (!isConnected) {
    return (
      <div className="panel mx-auto max-w-lg p-8 text-center">
        <h1 className="mb-2 text-2xl text-ink-50">Connect your wallet</h1>
        <p className="text-sm text-ink-300">
          Connect the wallet that was named as a beneficiary. Only that address can claim its share.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <header>
        <h1 className="text-3xl text-ink-50">Claim your share</h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-300">
          Enter the address of the plan owner who named you. Each beneficiary claims independently — you
          don't need anyone else to act first.
        </p>
      </header>

      <section className="panel p-6">
        <label className="label" htmlFor="owner">
          Plan owner's address
        </label>
        <input
          id="owner"
          className="field mono"
          placeholder="0x…"
          value={ownerInput}
          onChange={(e) => setOwnerInput(e.target.value)}
        />
        {ownerInput && !owner && <p className="mt-2 text-xs text-crimson">Not a valid address.</p>}
      </section>

      {owner && (
        <section className="panel p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="label mb-0">Plan</div>
              <div className="mono text-ink-100">{shortAddress(owner)}</div>
            </div>
            <StateBadge state={state} />
          </div>

          {state === "None" && <p className="text-sm text-ink-400">No plan is registered at this address.</p>}

          {state !== "None" && !isKin && (
            <p className="text-sm text-amber-warn">
              This wallet ({shortAddress(address)}) is not a registered beneficiary of that plan.
            </p>
          )}

          {isKin && (
            <>
              <div className="mb-5 rounded-md border border-ink-700 bg-ink-850/60 p-4">
                <div className="flex items-baseline justify-between">
                  <span className="text-sm text-ink-300">Your share</span>
                  <span className="font-display text-2xl text-brass-400">
                    {bpsToPercent(shareBps as number)}
                  </span>
                </div>
              </div>

              {state !== "Distributable" ? (
                <p className="text-sm leading-relaxed text-ink-300">
                  Nothing is claimable yet. The owner is still {state.toLowerCase()}
                  {state === "Locked"
                    ? " — they have until the lock period expires to verify, and if they do, nothing is distributed."
                    : " and checking in on schedule."}
                </p>
              ) : (
                <div className="space-y-3">
                  {(assets ?? []).length === 0 && (
                    <p className="text-sm text-ink-400">This plan has no escrowed assets.</p>
                  )}

                  {(assets ?? []).map((asset, index) => {
                    const claimable = (claimables?.[index * 2]?.result as bigint | undefined) ?? 0n;
                    const alreadyClaimed = (claimables?.[index * 2 + 1]?.result as boolean | undefined) ?? false;
                    const isNative = asset.toLowerCase() === NATIVE_ASSET;

                    return (
                      <div
                        key={asset}
                        className="flex items-center justify-between gap-4 rounded-md border border-ink-700 bg-ink-850/60 px-4 py-3"
                      >
                        <div>
                          <div className="text-sm text-ink-100">
                            {isNative ? "HSK (native)" : <span className="mono">{shortAddress(asset)}</span>}
                          </div>
                          <div className="tabular-nums text-lg text-ink-50">{formatEther(claimable)}</div>
                        </div>
                        <button
                          className="btn-primary shrink-0"
                          onClick={() => handleClaim(asset)}
                          disabled={alreadyClaimed || claimable === 0n || isPending || confirming}
                        >
                          {alreadyClaimed ? "Claimed ✓" : "Claim"}
                        </button>
                      </div>
                    );
                  })}

                  {(assets ?? []).length > 1 && (
                    <button
                      className="btn-ghost w-full"
                      onClick={handleClaimAll}
                      disabled={isPending || confirming}
                    >
                      Claim everything in one transaction
                    </button>
                  )}
                </div>
              )}
            </>
          )}

          {txError && <p className="mt-3 text-sm text-crimson">{txError.message}</p>}
        </section>
      )}
    </div>
  );
}
