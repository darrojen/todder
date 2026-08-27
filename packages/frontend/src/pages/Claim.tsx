import { useState } from "react";
import { isAddress, formatEther } from "viem";
import { useAccount, useReadContract, useReadContracts, useWaitForTransactionReceipt, useWriteContract } from "wagmi";

import { StateBadge } from "../components/StateBadge";
import { ConnectButton } from "../components/ConnectButton";
import { EmptyState } from "../components/EmptyState";
import { NATIVE_ASSET, REGISTRY_ABI, VAULT_ABI } from "../contracts";
import { bpsToPercent, formatAmount, shortAddress, stateName } from "../lib/format";
import { useContracts } from "../settings";

/**
 * Kin-facing portal. A beneficiary pastes the Owner's address, sees their share
 * and what's claimable, and claims each asset independently.
 */
export function Claim() {
  const { address, isConnected } = useAccount();
  const [ownerInput, setOwnerInput] = useState("");
  const contracts = useContracts();

  const owner = isAddress(ownerInput.trim()) ? (ownerInput.trim() as `0x${string}`) : undefined;
  const enabled = Boolean(owner && address && contracts.configured);

  const registry = { address: contracts.registry.value as `0x${string}`, abi: REGISTRY_ABI } as const;
  const vault = { address: contracts.vault.value as `0x${string}`, abi: VAULT_ABI } as const;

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
      <EmptyState
        title="Connect your wallet"
        body="Connect the wallet that was named as a beneficiary. Only that address can claim its share."
        action={<ConnectButton />}
      />
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-gray-1000 sm:text-3xl">
          Claim your share
        </h1>
        <p className="mt-2 text-[13px] leading-relaxed text-gray-900 sm:text-sm">
          Enter the address of the plan owner who named you. Each beneficiary claims independently —
          you don't need anyone else to act first.
        </p>
      </header>

      <section className="panel p-4 sm:p-6">
        <label className="label" htmlFor="owner">
          Plan owner's address
        </label>
        <input
          id="owner"
          className="field font-mono"
          placeholder="0x…"
          spellCheck={false}
          autoCapitalize="none"
          value={ownerInput}
          onChange={(e) => setOwnerInput(e.target.value)}
        />
        {ownerInput && !owner && <p className="mt-2 text-xs text-red">Not a valid address.</p>}
      </section>

      {owner && (
        <section className="panel p-4 sm:p-6">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="eyebrow">Plan</div>
              <div className="mt-1 font-mono text-sm text-gray-1000">{shortAddress(owner)}</div>
            </div>
            <StateBadge state={state} />
          </div>

          {state === "None" && (
            <p className="text-sm text-gray-600">No plan is registered at this address.</p>
          )}

          {state !== "None" && !isKin && (
            <p className="text-[13px] leading-relaxed text-amber">
              This wallet ({shortAddress(address)}) is not a registered beneficiary of that plan.
            </p>
          )}

          {isKin && (
            <>
              <div className="mb-5 flex items-center justify-between rounded-md border border-gray-200 bg-gray-100 px-4 py-3">
                <span className="eyebrow">Your share</span>
                <span className="font-mono text-2xl tabular-nums text-gray-1000">
                  {bpsToPercent(shareBps as number)}
                </span>
              </div>

              {state !== "Distributable" ? (
                <p className="text-[13px] leading-relaxed text-gray-900">
                  Nothing is claimable yet. The owner is still {state.toLowerCase()}
                  {state === "Locked"
                    ? " — they have until the lock period expires to verify, and if they do, nothing is distributed."
                    : " and checking in on schedule."}
                </p>
              ) : (
                <div className="space-y-3">
                  {(assets ?? []).length === 0 && (
                    <p className="text-sm text-gray-600">This plan has no escrowed assets.</p>
                  )}

                  {(assets ?? []).length > 0 && (
                    <div className="list">
                      {(assets ?? []).map((asset, index) => {
                        const claimable = (claimables?.[index * 2]?.result as bigint | undefined) ?? 0n;
                        const alreadyClaimed =
                          (claimables?.[index * 2 + 1]?.result as boolean | undefined) ?? false;
                        const isNative = asset.toLowerCase() === NATIVE_ASSET;

                        return (
                          <div key={asset} className="row">
                            <div className="min-w-0">
                              <div className="eyebrow">
                                {isNative ? "HSK (native)" : shortAddress(asset)}
                              </div>
                              <div
                                className="mt-1 truncate font-mono text-lg tabular-nums text-gray-1000"
                                title={formatEther(claimable)}
                              >
                                {formatAmount(claimable)}
                              </div>
                            </div>
                            <button
                              className="btn-primary shrink-0"
                              onClick={() => handleClaim(asset)}
                              disabled={alreadyClaimed || claimable === 0n || isPending || confirming}
                            >
                              {alreadyClaimed ? "Claimed" : "Claim"}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {(assets ?? []).length > 1 && (
                    <button
                      className="btn-secondary w-full"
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

          {txError && <p className="mt-4 text-xs leading-relaxed text-red">{txError.message}</p>}
        </section>
      )}
    </div>
  );
}
