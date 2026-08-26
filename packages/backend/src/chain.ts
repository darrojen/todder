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
