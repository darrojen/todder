import { parseAbi } from "viem";

export const REGISTRY_ABI = parseAbi([
  "function register(uint64 checkInInterval, uint64 lockPeriod, address[] kinAccounts, uint16[] sharesBps, bytes32 contactHash)",
  "function checkIn()",
  "function poke(address owner)",
  "function updateKin(address[] kinAccounts, uint16[] sharesBps)",
  "function updateSchedule(uint64 checkInInterval, uint64 lockPeriod)",
  "function previewState(address owner) view returns (uint8)",
  "function isDistributable(address owner) view returns (bool)",
  "function planOf(address owner) view returns (Plan)",
  "function kinOf(address owner) view returns (Kin[])",
  "function sharesOf(address owner, address kin) view returns (uint16)",
  "function kinCountOf(address owner) view returns (uint256)",
  "function deadlinesOf(address owner) view returns (uint64 checkInDeadline, uint64 distributableAt)",
  "struct Plan { uint64 checkInInterval; uint64 lockPeriod; uint64 lastCheckIn; uint64 lockedAt; uint8 state; bytes32 contactHash; }",
  "struct Kin { address account; uint16 sharesBps; }",
]);

export const VAULT_ABI = parseAbi([
  "function depositNative() payable",
  "function depositERC20(address token, uint256 amount)",
  "function withdraw(address asset, uint256 amount)",
  "function claim(address owner, address asset) returns (uint256)",
  "function claimFor(address owner, address asset, address kin, uint256 deadline, bytes signature) returns (uint256)",
  "function claimAll(address owner) returns (uint256)",
  "function balanceOf(address owner, address asset) view returns (uint256)",
  "function claimableOf(address owner, address asset, address kin) view returns (uint256)",
  "function claimed(address owner, address asset, address kin) view returns (bool)",
  "function assetsOf(address owner) view returns (address[])",
  "function snapshotTaken(address owner, address asset) view returns (bool)",
]);

export const ERC20_ABI = parseAbi([
  "function approve(address spender, uint256 amount) returns (bool)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function balanceOf(address account) view returns (uint256)",
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)",
]);

export const NATIVE_ASSET = "0x0000000000000000000000000000000000000000" as const;

/**
 * Addresses are *not* exported from here any more. They can be overridden at
 * runtime in developer mode, and per chain, so a module-level constant would go
 * stale the moment you switched networks. Use `useContracts()` from
 * `settings.ts` instead — it resolves the override, then the env value.
 */
