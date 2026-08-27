import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Connector } from "wagmi";
import { useConnect, useConnectors } from "wagmi";

import { useTargetChain } from "../settings";
import { walletConnectEnabled } from "../wagmi";

/**
 * Wallet picker. The list is not hard-coded: every extension that announces
 * itself over EIP-6963 arrives as its own connector with the name and icon it
 * published, so MetaMask, Rabby, Phantom, OKX, Brave and Trust all appear here
 * without this file knowing they exist. WalletConnect and Coinbase Wallet are
 * added as explicit remote options for people with no extension installed.
 */
export function WalletModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const connectors = useConnectors();
  const { connect, error, reset } = useConnect();
  const [pendingUid, setPendingUid] = useState<string>();
  const target = useTargetChain();

  const { installed, remote, needsWallet } = useMemo(() => {
    /*
     * EIP-6963 connectors use the wallet's reverse-DNS id ("io.metamask"); the
     * generic fallback from `injected()` keeps the literal id "injected". If any
     * wallet announced itself, the fallback is redundant — it would only reach
     * `window.ethereum`, which is one of the announced wallets — and showing it
     * would list the same wallet twice.
     */
    const announced = connectors.filter((c) => c.type === "injected" && c.id !== "injected");
    const fallback = connectors.find((c) => c.id === "injected");
    const hasWindowProvider =
      typeof window !== "undefined" && Boolean((window as { ethereum?: unknown }).ethereum);

    // Some wallets announce more than once; keep the first of each name.
    const seen = new Set<string>();
    const dedupedInstalled = (
      announced.length > 0 ? announced : hasWindowProvider && fallback ? [fallback] : []
    ).filter((c) => {
      const key = c.name.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    // The Coinbase extension announces itself too, so drop its SDK duplicate.
    const remoteOptions = connectors.filter(
      (c) => c.type !== "injected" && !seen.has(c.name.toLowerCase()),
    );

    return {
      installed: dedupedInstalled,
      remote: remoteOptions,
      needsWallet: dedupedInstalled.length === 0,
    };
  }, [connectors]);

  // Escape to dismiss, and stop the page behind the sheet from scrolling.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, onClose]);

  // Clear any stale failure when the sheet is reopened.
  useEffect(() => {
    if (open) {
      reset();
      setPendingUid(undefined);
    }
  }, [open, reset]);

  if (!open) return null;

  function handleConnect(connector: Connector) {
    setPendingUid(connector.uid);
    /*
     * Passing `chainId` makes the wallet switch to — and, for an unknown network
     * like HashKey Chain, offer to add — the right chain during the connect
     * handshake, instead of leaving the user on Ethereum mainnet staring at a
     * "wrong network" banner.
     */
    connect(
      { connector, chainId: target.id },
      {
        onSuccess: () => onClose(),
        onSettled: () => setPendingUid(undefined),
      },
    );
  }

  return createPortal(
    /*
     * Portalled to <body> on purpose. This lives inside the sticky header, and
     * the header carries `backdrop-blur` — a backdrop-filter makes an element a
     * containing block for fixed-position descendants, so `fixed inset-0` here
     * would resolve against the 56px header instead of the viewport and the
     * sheet would render off-screen.
     */
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wallet-modal-title"
    >
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />

      {/* Bottom sheet on phones, centred dialog from `sm` up. */}
      <div className="panel relative w-full max-w-sm rounded-b-none pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:rounded-b-lg sm:pb-2">
        <div className="flex items-center justify-between border-b border-gray-200 px-4 py-3">
          <h2 id="wallet-modal-title" className="text-sm font-medium text-gray-1000">
            Connect a wallet
          </h2>
          <button className="btn-ghost -mr-2 h-9 w-9 px-0" onClick={onClose} aria-label="Close">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
              <path d="M3 3l8 8m0-8l-8 8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-2">
          {installed.length > 0 && (
            <Group label="Detected">
              {installed.map((connector) => (
                <WalletRow
                  key={connector.uid}
                  connector={connector}
                  tag="Installed"
                  pending={pendingUid === connector.uid}
                  disabled={Boolean(pendingUid)}
                  onClick={() => handleConnect(connector)}
                />
              ))}
            </Group>
          )}

          {remote.length > 0 && (
            <Group label={installed.length > 0 ? "Other options" : "Connect remotely"}>
              {remote.map((connector) => (
                <WalletRow
                  key={connector.uid}
                  connector={connector}
                  pending={pendingUid === connector.uid}
                  disabled={Boolean(pendingUid)}
                  onClick={() => handleConnect(connector)}
                />
              ))}
            </Group>
          )}

          {needsWallet && (
            <p className="px-2 py-3 text-xs leading-relaxed text-gray-600">
              No wallet extension detected.{" "}
              <a
                className="text-gray-1000 underline decoration-gray-500 underline-offset-4"
                href="https://metamask.io/download/"
                target="_blank"
                rel="noreferrer"
              >
                Install MetaMask
              </a>
              {walletConnectEnabled
                ? ", or use WalletConnect above to pair a wallet on your phone."
                : ", or open this page in your wallet's built-in browser."}
            </p>
          )}

          {error && (
            <p className="mt-1 px-2 pb-2 text-xs leading-relaxed text-red">
              {error.message.includes("rejected")
                ? "You dismissed the request in your wallet."
                : error.message}
            </p>
          )}
        </div>

        <p className="border-t border-gray-200 px-4 py-3 text-[11px] leading-relaxed text-gray-600">
          Connecting only shares your address. Todder runs on{" "}
          <span className="font-mono text-gray-900">{target.name}</span> — your wallet will be asked
          to add or switch to it.
        </p>
      </div>
    </div>,
    document.body,
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="mb-1 last:mb-0">
      <div className="eyebrow px-2 pt-2 pb-1.5">{label}</div>
      {children}
    </div>
  );
}

function WalletRow({
  connector,
  tag,
  pending,
  disabled,
  onClick,
}: {
  connector: Connector;
  tag?: string;
  pending: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      className="flex h-12 w-full items-center gap-3 rounded-md px-2 text-left transition-colors hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-40"
      onClick={onClick}
      disabled={disabled}
    >
      <ConnectorIcon connector={connector} />
      <span className="min-w-0 flex-1 truncate text-sm text-gray-1000">{connector.name}</span>
      {pending ? (
        <span className="font-mono text-[11px] text-gray-900">approve…</span>
      ) : (
        tag && <span className="font-mono text-[10px] text-gray-600">{tag}</span>
      )}
    </button>
  );
}

function ConnectorIcon({ connector }: { connector: Connector }) {
  const tile = "flex h-7 w-7 shrink-0 items-center justify-center rounded-md";

  // EIP-6963 wallets publish their own icon as a data URI.
  if (connector.icon) {
    return <img src={connector.icon} alt="" className={`${tile} object-contain`} />;
  }
  if (connector.type === "walletConnect") {
    return (
      <span className={`${tile} bg-blue/15 text-blue`}>
        <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path
            d="M5 8.2c2.8-2.7 7.2-2.7 10 0M7.1 10.3c1.6-1.6 4.2-1.6 5.8 0"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      </span>
    );
  }
  if (connector.type === "coinbaseWallet") {
    return (
      <span className={`${tile} bg-blue text-bg`}>
        <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true">
          <circle cx="10" cy="10" r="9" fill="currentColor" opacity="0.25" />
          <rect x="7" y="7" width="6" height="6" rx="1.4" fill="currentColor" />
        </svg>
      </span>
    );
  }
  return (
    <span className={`${tile} border border-gray-400 bg-gray-100 font-mono text-xs text-gray-900`}>
      {connector.name.slice(0, 1).toUpperCase()}
    </span>
  );
}
