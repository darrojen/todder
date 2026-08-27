import { ethers } from "ethers";
import { canRelay, config } from "./config";

/**
 * Minimal human-readable ABIs. Hand-written on purpose so the backend does not
 * depend on Hardhat build artifacts — it can run against any deployment.
 */
export const REGISTRY_ABI = [
  "function previewState(address owner) view returns (uint8)",
  "function isDistributable(address owner) view returns (bool)",
  "function planOf(address owner) view returns (tuple(uint64 checkInInterval,uint64 lockPeriod,uint64 lastCheckIn,uint64 lockedAt,uint8 state,bytes32 contactHash))",
  "function kinOf(address owner) view returns (tuple(address account,uint16 sharesBps)[])",
  "function sharesOf(address owner, address kin) view returns (uint16)",
  "function deadlinesOf(address owner) view returns (uint64 checkInDeadline, uint64 distributableAt)",
  "function relayerCheckIn(address owner)",
  "function poke(address owner)",
  "function hasRole(bytes32 role, address account) view returns (bool)",
  "function RELAYER_ROLE() view returns (bytes32)",
  "event CheckedIn(address indexed owner, address indexed caller, uint64 timestamp, bool recoveredFromLock)",
];

/**
 * Vault ABI — only the members the relayer needs to deliver a gasless claim and
 * to sanity-check one before spending gas on it.
 */
export const VAULT_ABI = [
  "function claimFor(address owner, address asset, address kin, uint256 deadline, bytes signature) returns (uint256)",
  "function claimableOf(address owner, address asset, address kin) view returns (uint256)",
  "function claimed(address owner, address asset, address kin) view returns (bool)",
];

export const PlanState = {
  0: "None",
  1: "Active",
  2: "Locked",
  3: "Distributable",
} as const;

export type PlanStateName = (typeof PlanState)[keyof typeof PlanState];

export const provider = new ethers.JsonRpcProvider(config.rpcUrl);

export const relayerWallet = config.relayerPrivateKey
  ? new ethers.Wallet(config.relayerPrivateKey, provider)
  : undefined;

/** Read-only registry handle. Undefined until REGISTRY_ADDRESS is configured. */
export const registryRead = config.registryAddress
  ? new ethers.Contract(config.registryAddress, REGISTRY_ABI, provider)
  : undefined;

/** Write handle used to bridge off-chain verification results on-chain. */
export const registryWrite =
  canRelay && relayerWallet
    ? new ethers.Contract(config.registryAddress, REGISTRY_ABI, relayerWallet)
    : undefined;

/** Read-only vault handle. Undefined until VAULT_ADDRESS is configured. */
export const vaultRead = config.vaultAddress
  ? new ethers.Contract(config.vaultAddress, VAULT_ABI, provider)
  : undefined;

/** Write handle for delivering gasless claims (`claimFor`). */
export const vaultWrite =
  relayerWallet && config.vaultAddress
    ? new ethers.Contract(config.vaultAddress, VAULT_ABI, relayerWallet)
    : undefined;

export async function readState(owner: string): Promise<PlanStateName | "Unknown"> {
  if (!registryRead) return "Unknown";
  try {
    const raw = Number(await registryRead.previewState(owner));
    return (PlanState as Record<number, PlanStateName>)[raw] ?? "Unknown";
  } catch {
    return "Unknown";
  }
}

/**
 * THE TRUST BOUNDARY. Phone/email verification cannot happen on-chain, so a
 * trusted relayer wallet asserts "this Owner proved liveness". See
 * docs/TRUST_MODEL.md — the relayer can only refresh liveness, never trigger a
 * distribution, and the Owner's own `checkIn()` bypasses it entirely.
 */
export async function submitRelayerCheckIn(owner: string): Promise<{ txHash: string }> {
  if (!registryWrite) {
    throw new Error(
      "relayer not configured — set RELAYER_PRIVATE_KEY and REGISTRY_ADDRESS in .env",
    );
  }
  const tx = await registryWrite.relayerCheckIn(owner);
  const receipt = await tx.wait();
  return { txHash: receipt?.hash ?? tx.hash };
}

export async function submitPoke(owner: string): Promise<string | undefined> {
  if (!registryWrite) return undefined;
  try {
    const tx = await registryWrite.poke(owner);
    const receipt = await tx.wait();
    return receipt?.hash ?? tx.hash;
  } catch (err) {
    console.warn(`[chain] poke(${owner}) failed:`, err);
    return undefined;
  }
}

/** True when the relayer can actually deliver gasless claims. */
export const canRelayClaims = Boolean(vaultWrite);

export interface ClaimForRequest {
  owner: string;
  asset: string;
  kin: string;
  deadline: string; // uint256 as decimal string
  signature: string;
}

/**
 * Deliver a Kin's pre-signed claim and pay the gas for it. The relayer is
 * trustless here: `claimFor` verifies the EIP-712 signature on-chain and pays
 * the recovered Kin, so the relayer can neither redirect funds nor forge a
 * claim — it can only choose whether to broadcast one the Kin already signed.
 */
export async function submitClaimFor(req: ClaimForRequest): Promise<{ txHash: string; amount: string }> {
  if (!vaultWrite) {
    throw new Error("relayer not configured for claims — set RELAYER_PRIVATE_KEY and VAULT_ADDRESS in .env");
  }

  const args = [req.owner, req.asset, req.kin, BigInt(req.deadline), req.signature] as const;

  // Simulate first so a bad signature / not-yet-distributable / already-claimed
  // surfaces as a clean 4xx instead of a broadcast that burns gas and reverts.
  let amount: bigint;
  try {
    amount = await vaultWrite.claimFor.staticCall(...args);
  } catch (err) {
    throw new ClaimRelayError(decodeClaimRevert(err));
  }

  const tx = await vaultWrite.claimFor(...args);
  const receipt = await tx.wait();
  return { txHash: receipt?.hash ?? tx.hash, amount: amount.toString() };
}

/** A claim that can never succeed (bad sig, wrong state) — a client error, not ours. */
export class ClaimRelayError extends Error {}

/** Map the vault's custom errors to human sentences for the API response. */
function decodeClaimRevert(err: unknown): string {
  const name =
    (err as { revert?: { name?: string } })?.revert?.name ??
    (err as { errorName?: string })?.errorName ??
    "";
  switch (name) {
    case "SignatureExpired":
      return "the signature has expired — sign a fresh claim";
    case "InvalidSignature":
      return "signature does not match the named beneficiary";
    case "NotDistributable":
      return "this plan is not distributable yet";
    case "NotKin":
      return "the signer is not a beneficiary of this plan";
    case "AlreadyClaimed":
      return "this share has already been claimed";
    case "NothingToClaim":
      return "there is nothing to claim for this asset";
    default:
      return "claim could not be relayed (it would revert on-chain)";
  }
}

/** Startup diagnostic: is the relayer wallet actually authorised on-chain? */
export async function checkRelayerAuthorisation(): Promise<string> {
  if (!registryRead) return "registry address not configured";
  if (!relayerWallet) return "relayer key not configured";
  try {
    const role = await registryRead.RELAYER_ROLE();
    const ok = await registryRead.hasRole(role, relayerWallet.address);
    return ok
      ? `relayer ${relayerWallet.address} holds RELAYER_ROLE`
      : `WARNING: relayer ${relayerWallet.address} does NOT hold RELAYER_ROLE — grant it or check-ins will revert`;
  } catch (err) {
    return `could not verify relayer role: ${err}`;
  }
}
