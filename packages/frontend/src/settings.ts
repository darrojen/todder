import { useMemo, useSyncExternalStore } from "react";

import { activeChainId, supportedChains, type SupportedChainId } from "./chains";
import { ENV_BACKEND_URL, ENV_CONTRACTS } from "./env";

/**
 * Runtime settings, persisted to localStorage.
 *
 * Everything here is *also* configurable at build time through `VITE_*` env
 * vars, which is the right default for a deployed site. But a build-time chain
 * id means you cannot point the running app at a freshly deployed testnet
 * without editing `.env` and restarting Vite — so developer mode layers
 * overrides on top of the env values, and the Settings page shows which of the
 * two won for every single field.
 *
 * Overrides only apply while `devMode` is on. Turning it off restores the
 * shipped configuration without discarding what you typed.
 */
export interface Settings {
  devMode: boolean;
  /** Ignored unless `devMode`. */
  chainId?: SupportedChainId;
  /** Ignored unless `devMode`. */
  backendUrl?: string;
  /**
   * Keyed by chain id, because a contract address is meaningless on another
   * network — the same bytes point at nothing, or at something unrelated.
   */
  contracts?: Partial<Record<SupportedChainId, ContractOverride>>;
}

export interface ContractOverride {
  registry?: string;
  vault?: string;
  demoToken?: string;
}

const STORAGE_KEY = "todder.settings.v1";
const DEFAULTS: Settings = { devMode: false };

function readStored(): Settings {
  if (typeof localStorage === "undefined") return DEFAULTS;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULTS;
    const parsed = JSON.parse(raw) as Settings;
    // Never trust the stored value: a stale build may have written a chain id
    // that this build no longer supports.
    if (parsed.chainId && !supportedChains.some((c) => c.id === parsed.chainId)) {
      delete parsed.chainId;
    }
    return { ...DEFAULTS, ...parsed };
  } catch {
    return DEFAULTS;
  }
}

let current = readStored();
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): Settings {
  return current;
}

/** Read the current settings outside React (used by the API client). */
export function getSettings(): Settings {
  return current;
}

export function updateSettings(patch: Partial<Settings>) {
  current = { ...current, ...patch };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    // Private-browsing quota failure. Keep the in-memory value; it just won't
    // survive a reload, which is a better outcome than throwing mid-render.
  }
  emit();
}

export function resetSettings() {
  current = DEFAULTS;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* see updateSettings */
  }
  emit();
}

/** Merge a per-chain contract override without clobbering the other chains. */
export function updateContractOverride(chainId: SupportedChainId, patch: ContractOverride) {
  const contracts = { ...current.contracts };
  contracts[chainId] = { ...contracts[chainId], ...patch };
  updateSettings({ contracts });
}

// Settings written in another tab should not leave this one out of date.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== STORAGE_KEY) return;
    current = readStored();
    emit();
  });
}

/* ------------------------------------------------------------------ resolvers */

/** Where a resolved value came from — surfaced in the Settings page. */
export type ValueSource = "override" | "env" | "unset";

export interface ResolvedValue {
  value: string;
  source: ValueSource;
}

function pick(override: string | undefined, envValue: string): ResolvedValue {
  const trimmed = override?.trim();
  if (trimmed) return { value: trimmed, source: "override" };
  if (envValue) return { value: envValue, source: "env" };
  return { value: "", source: "unset" };
}

/** The chain the app targets: the dev override if set, otherwise `VITE_CHAIN_ID`. */
export function resolveChainId(settings: Settings): SupportedChainId {
  return settings.devMode && settings.chainId ? settings.chainId : activeChainId;
}

export interface ResolvedContracts {
  chainId: SupportedChainId;
  registry: ResolvedValue;
  vault: ResolvedValue;
  demoToken: ResolvedValue;
  /** False disables every contract read and write, and shows the header banner. */
  configured: boolean;
}

export function resolveContracts(settings: Settings): ResolvedContracts {
  const chainId = resolveChainId(settings);
  const override = settings.devMode ? settings.contracts?.[chainId] : undefined;

  /*
   * The env addresses describe whichever chain the build was configured for.
   * Once developer mode points somewhere else they are not a fallback — they
   * are addresses on a different network — so they are dropped rather than
   * silently reused, and the app reports itself unconfigured until you paste
   * that network's addresses in.
   */
  const env = chainId === activeChainId ? ENV_CONTRACTS : { registry: "", vault: "", demoToken: "" };

  const registry = pick(override?.registry, env.registry);
  const vault = pick(override?.vault, env.vault);

  return {
    chainId,
    registry,
    vault,
    demoToken: pick(override?.demoToken, env.demoToken),
    configured: Boolean(registry.value && vault.value),
  };
}

export function resolveBackendUrl(settings: Settings): string {
  const picked = pick(settings.devMode ? settings.backendUrl : undefined, ENV_BACKEND_URL);
  // Trailing slashes would double up against the `/api/...` paths.
  return picked.value.replace(/\/+$/, "");
}

/* ---------------------------------------------------------------------- hooks */

export function useSettings(): Settings {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/** The chain the app wants the wallet to be on, with its viem definition. */
export function useTargetChain() {
  const settings = useSettings();
  const id = resolveChainId(settings);
  const chain = supportedChains.find((c) => c.id === id) ?? supportedChains[0];
  return { id, chain, name: chain.name };
}

/** Effective contract addresses for the targeted chain. */
export function useContracts(): ResolvedContracts {
  const settings = useSettings();
  return useMemo(() => resolveContracts(settings), [settings]);
}
