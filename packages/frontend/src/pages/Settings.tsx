import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { isAddress } from "viem";
import { useAccount, useChainId, useSwitchChain } from "wagmi";

import { chainName, supportedChains, type SupportedChainId } from "../chains";
import { ENV_BACKEND_URL, ENV_RPC_URL } from "../env";
import { api } from "../lib/api";
import { shortAddress } from "../lib/format";
import {
  resetSettings,
  resolveBackendUrl,
  updateContractOverride,
  updateSettings,
  useContracts,
  useSettings,
  useTargetChain,
  type ValueSource,
} from "../settings";

export function Settings() {
  const settings = useSettings();
  const target = useTargetChain();
  const contracts = useContracts();
  const walletChainId = useChainId();
  const { isConnected, connector } = useAccount();
  const { switchChain, isPending: switching, error: switchError } = useSwitchChain();

  const backendUrl = resolveBackendUrl(settings);
  const health = useQuery({
    queryKey: ["health", backendUrl],
    queryFn: () => api.health(),
    retry: false,
    // The rest of the app polls every 10s; a diagnostics panel does not need to.
    refetchInterval: 30_000,
  });

  const onTargetChain = walletChainId === target.id;

  return (
    <div className="mx-auto max-w-2xl">
      <header className="mb-8">
        <div className="eyebrow mb-2">Settings</div>
        <h1 className="text-2xl font-semibold tracking-[-0.02em] sm:text-3xl">Network &amp; developer</h1>
        <p className="mt-2 text-[13px] leading-relaxed text-gray-900">
          Todder ships pointed at one network. Turn on developer mode to retarget the running app —
          useful right after a deploy, when you want to switch to testnet without editing{" "}
          <code className="mono">.env</code> and restarting Vite.
        </p>
      </header>

      {/* ------------------------------------------------------------- network */}
      <Section
        title="Network"
        hint={
          settings.devMode
            ? "Pick the chain this app targets. Contract addresses are stored per network."
            : "Fixed by VITE_CHAIN_ID at build time. Turn on developer mode to change it here."
        }
      >
        {settings.devMode ? (
          <div className="p-3 sm:p-4">
            <div className="grid gap-2 sm:grid-cols-3">
              {supportedChains.map((chain) => {
                const selected = chain.id === target.id;
                return (
                  <button
                    key={chain.id}
                    onClick={() => updateSettings({ chainId: chain.id as SupportedChainId })}
                    aria-pressed={selected}
                    className={`flex min-h-11 flex-col items-start gap-0.5 rounded-md border px-3 py-2.5 text-left transition-colors ${
                      selected
                        ? "border-gray-600 bg-gray-100"
                        : "border-gray-300 hover:border-gray-500"
                    }`}
                  >
                    <span className="text-[13px] font-medium text-gray-1000">{chain.name}</span>
                    <span className="font-mono text-[11px] text-gray-600">
                      {chain.id} · {chain.nativeCurrency.symbol}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <Row label="Target chain">
            <span className="font-mono text-[13px] text-gray-1000">
              {target.name} · {target.id}
            </span>
          </Row>
        )}

        <Row label="Your wallet is on">
          {isConnected ? (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <span
                className={`font-mono text-[13px] ${onTargetChain ? "text-gray-1000" : "text-red"}`}
              >
                {chainName(walletChainId)} · {walletChainId}
              </span>
              {!onTargetChain && (
                <button
                  className="btn-secondary h-8 px-2.5 text-[12px]"
                  disabled={switching}
                  onClick={() => switchChain({ chainId: target.id })}
                >
                  {switching ? "Switching…" : `Switch to ${target.id}`}
                </button>
              )}
            </div>
          ) : (
            <span className="text-[13px] text-gray-600">Not connected</span>
          )}
        </Row>

        <Row label="RPC endpoint">
          <span className="max-w-[60%] truncate font-mono text-[11px] text-gray-600">
            {ENV_RPC_URL}
          </span>
        </Row>

        {switchError && (
          <p className="border-t border-gray-200 px-3 py-2.5 text-xs text-red sm:px-4">
            {switchError.message.includes("rejected")
              ? "You dismissed the network switch in your wallet."
              : switchError.message}
          </p>
        )}
      </Section>

      {/* ----------------------------------------------------- developer mode */}
      <Section title="Developer mode" hint="Overrides live in this browser only. Nothing is sent anywhere.">
        <div className="row">
          <div className="min-w-0">
            <div className="text-[13px] text-gray-1000">Enable overrides</div>
            <p className="mt-0.5 text-xs leading-relaxed text-gray-600">
              Reveals the network picker and per-chain contract addresses.
            </p>
          </div>
          <Toggle
            checked={settings.devMode}
            onChange={(next) => updateSettings({ devMode: next })}
            label="Developer mode"
          />
        </div>
      </Section>

      {settings.devMode && (
        <>
          <Section
            title="Contract addresses"
            hint={`Stored against ${target.name} (${target.id}). Leave a field blank to fall back to .env.`}
          >
            <div className="space-y-4 p-3 sm:p-4">
              <AddressField
                label="Registry"
                envVar="VITE_REGISTRY_ADDRESS"
                resolved={contracts.registry}
                stored={settings.contracts?.[target.id]?.registry ?? ""}
                onChange={(registry) => updateContractOverride(target.id, { registry })}
              />
              <AddressField
                label="Vault"
                envVar="VITE_VAULT_ADDRESS"
                resolved={contracts.vault}
                stored={settings.contracts?.[target.id]?.vault ?? ""}
                onChange={(vault) => updateContractOverride(target.id, { vault })}
              />
              <AddressField
                label="Demo token"
                envVar="VITE_DEMO_TOKEN_ADDRESS"
                optional
                resolved={contracts.demoToken}
                stored={settings.contracts?.[target.id]?.demoToken ?? ""}
                onChange={(demoToken) => updateContractOverride(target.id, { demoToken })}
              />
            </div>

            <p className="border-t border-gray-200 px-3 py-3 text-xs leading-relaxed text-gray-600 sm:px-4">
              <code className="mono">npm run deploy:local</code> and{" "}
              <code className="mono">npm run deploy:testnet</code> both print these three addresses
              when they finish — paste them straight in.
            </p>
          </Section>

          <Section title="Backend" hint="Where the verification service is reachable.">
            <div className="p-3 sm:p-4">
              <label className="label" htmlFor="backend-url">
                Base URL
              </label>
              <input
                id="backend-url"
                className="field font-mono"
                placeholder={ENV_BACKEND_URL}
                spellCheck={false}
                autoCapitalize="none"
                inputMode="url"
                value={settings.backendUrl ?? ""}
                onChange={(e) => updateSettings({ backendUrl: e.target.value })}
              />
              <p className="mt-2 text-xs text-gray-600">
                Blank uses <code className="mono">{ENV_BACKEND_URL}</code> from{" "}
                <code className="mono">VITE_BACKEND_URL</code>.
              </p>
            </div>
          </Section>
        </>
      )}

      {/* --------------------------------------------------------- diagnostics */}
      <Section title="Diagnostics" hint="What the app is actually using right now.">
        <Row label="Contracts">
          <span className={`font-mono text-[13px] ${contracts.configured ? "text-green" : "text-amber"}`}>
            {contracts.configured ? "configured" : "not configured"}
          </span>
        </Row>
        <Row label="Registry in use">
          <SourcedAddress resolved={contracts.registry} />
        </Row>
        <Row label="Vault in use">
          <SourcedAddress resolved={contracts.vault} />
        </Row>
        <Row label="Wallet">
          <span className="font-mono text-[13px] text-gray-1000">
            {isConnected ? (connector?.name ?? "connected") : "—"}
          </span>
        </Row>
        <Row label="Backend">
          <span className="max-w-[60%] truncate font-mono text-[11px] text-gray-600">
            {backendUrl}
          </span>
        </Row>
        <Row label="Backend reachable">
          {health.isLoading ? (
            <span className="font-mono text-[13px] text-gray-600">checking…</span>
          ) : health.data ? (
            <span className="font-mono text-[13px] text-green">yes</span>
          ) : (
            <span className="font-mono text-[13px] text-red">no</span>
          )}
        </Row>
        {health.data && (
          <>
            <Row label="Mock mode">
              <span className="font-mono text-[13px] text-gray-1000">
                {health.data.mockMode ? "on — codes returned in the API" : "off — real messaging"}
              </span>
            </Row>
            <Row label="Relayer">
              <span
                className={`font-mono text-[13px] ${health.data.relayerConfigured ? "text-green" : "text-amber"}`}
              >
                {health.data.relayerConfigured
                  ? shortAddress(health.data.relayerAddress ?? undefined)
                  : "not authorised"}
              </span>
            </Row>
          </>
        )}
      </Section>

      {/*
       * A frontend pointed at one deployment while the backend relays to another
       * is the single most confusing failure in this stack: everything loads,
       * verification succeeds, and the on-chain check-in lands somewhere you are
       * not looking. Cheap to detect, so detect it.
       */}
      {health.data?.registryAddress &&
        contracts.registry.value &&
        health.data.registryAddress.toLowerCase() !== contracts.registry.value.toLowerCase() && (
          <div className="panel mb-6 border-amber/25 bg-amber/[0.04] p-4">
            <div className="text-[13px] font-medium text-amber">Frontend and backend disagree</div>
            <p className="mt-1.5 text-xs leading-relaxed text-gray-900">
              This page is reading{" "}
              <code className="mono break-all">{contracts.registry.value}</code>, but the backend
              relays to <code className="mono break-all">{health.data.registryAddress}</code>.
              Verification will appear to succeed and the check-in will land on the other
              deployment. Line up <code className="mono">REGISTRY_ADDRESS</code> in{" "}
              <code className="mono">.env</code> with the address above.
            </p>
          </div>
        )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-gray-600">
          Settings are stored in this browser under{" "}
          <code className="mono">todder.settings.v1</code>.
        </p>
        <button className="btn-secondary w-full sm:w-auto" onClick={() => resetSettings()}>
          Reset to shipped defaults
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ subviews */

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
    <section className="mb-6">
      <div className="mb-3">
        <h2 className="text-[15px] font-medium text-gray-1000">{title}</h2>
        {hint && <p className="mt-1 text-xs leading-relaxed text-gray-600">{hint}</p>}
      </div>
      <div className="list">{children}</div>
    </section>
  );
}

/** Label/value line that stacks instead of squashing the value on narrow screens. */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 bg-surface px-3 py-3 sm:px-4">
      <span className="text-[13px] text-gray-900">{label}</span>
      {children}
    </div>
  );
}

const SOURCE_LABEL: Record<ValueSource, string> = {
  override: "override",
  env: ".env",
  unset: "unset",
};

function SourcedAddress({ resolved }: { resolved: { value: string; source: ValueSource } }) {
  if (!resolved.value) {
    return <span className="font-mono text-[13px] text-amber">unset</span>;
  }
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="font-mono text-[11px] text-gray-1000">{shortAddress(resolved.value)}</span>
      <span className="font-mono text-[10px] text-gray-600">{SOURCE_LABEL[resolved.source]}</span>
    </span>
  );
}

function AddressField({
  label,
  envVar,
  optional,
  resolved,
  stored,
  onChange,
}: {
  label: string;
  envVar: string;
  optional?: boolean;
  resolved: { value: string; source: ValueSource };
  stored: string;
  onChange: (value: string) => void;
}) {
  const trimmed = stored.trim();
  const invalid = trimmed.length > 0 && !isAddress(trimmed);

  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <label className="label mb-0" htmlFor={`addr-${envVar}`}>
          {label}
          {optional && <span className="ml-1.5 font-normal text-gray-600">optional</span>}
        </label>
        <span className="font-mono text-[10px] text-gray-600">
          {resolved.source === "override"
            ? "using override"
            : resolved.source === "env"
              ? `using ${envVar}`
              : "unset"}
        </span>
      </div>
      <input
        id={`addr-${envVar}`}
        className={`field font-mono ${invalid ? "border-red focus:border-red" : ""}`}
        placeholder={resolved.source === "env" ? resolved.value : "0x…"}
        spellCheck={false}
        autoCapitalize="none"
        autoComplete="off"
        value={stored}
        onChange={(e) => onChange(e.target.value)}
      />
      {invalid && <p className="mt-1.5 text-xs text-red">Not a valid 20-byte address.</p>}
    </div>
  );
}

/**
 * Switch built on a real checkbox so it is keyboard- and screen-reader-native,
 * with the input covering the track for a 44px touch target.
 */
function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  // Guards against a stale visual state if the store changes from another tab.
  const [local, setLocal] = useState(checked);
  useEffect(() => setLocal(checked), [checked]);

  return (
    <label className="relative inline-flex h-11 shrink-0 items-center">
      <input
        type="checkbox"
        className="peer absolute inset-0 h-full w-full cursor-pointer opacity-0"
        checked={local}
        aria-label={label}
        onChange={(e) => {
          setLocal(e.target.checked);
          onChange(e.target.checked);
        }}
      />
      <span
        className={`pointer-events-none flex h-6 w-11 items-center rounded-full border transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-gray-600 ${
          local ? "border-gray-1000 bg-gray-1000" : "border-gray-400 bg-gray-100"
        }`}
      >
        <span
          className={`h-4 w-4 rounded-full transition-transform ${
            local ? "translate-x-6 bg-bg" : "translate-x-1 bg-gray-600"
          }`}
        />
      </span>
    </label>
  );
}
