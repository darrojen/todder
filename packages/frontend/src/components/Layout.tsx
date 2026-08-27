import { useEffect, useState } from "react";
import { NavLink, Link, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { useAccount, useChainId, useSwitchChain } from "wagmi";

import { ConnectButton } from "./ConnectButton";
import { Disclaimer } from "./Disclaimer";
import { chainName } from "../chains";
import { useContracts, useTargetChain } from "../settings";

const NAV = [
  { to: "/register", label: "Register" },
  { to: "/dashboard", label: "Dashboard" },
  { to: "/verify", label: "Verify" },
  { to: "/claim", label: "Claim" },
  { to: "/settings", label: "Settings" },
];

export function Layout({ children }: { children: ReactNode }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const { pathname } = useLocation();
  const contracts = useContracts();

  // Close the mobile sheet whenever the route changes.
  useEffect(() => setMenuOpen(false), [pathname]);

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-40 border-b border-gray-200 bg-bg/80 backdrop-blur-md">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-4 px-4 sm:gap-6 sm:px-6">
          <Link to="/" className="flex min-w-0 items-center gap-2 sm:gap-2.5">
            <Mark />
            <span className="text-[17px] font-semibold tracking-[-0.02em] text-gray-1000 sm:text-[19px]">
              Todder
            </span>
            <span className="hidden font-mono text-[11px] text-gray-600 lg:inline">/ bequest</span>
            <BetaBadge />
          </Link>

          <nav className="hidden gap-0.5 md:flex">
            {NAV.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `rounded-md px-2.5 py-1.5 text-[13px] transition-colors ${
                    isActive ? "text-gray-1000" : "text-gray-900 hover:text-gray-1000"
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
            <ConnectButton />
            <button
              className="btn-ghost -mr-2 h-10 w-10 px-0 md:hidden"
              aria-label={menuOpen ? "Close menu" : "Open menu"}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
            >
              {menuOpen ? <CloseIcon /> : <MenuIcon />}
            </button>
          </div>
        </div>

        {menuOpen && (
          <nav className="border-t border-gray-200 bg-bg px-2 pb-2 md:hidden">
            {NAV.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `flex h-12 items-center rounded-md px-3 text-sm ${
                    isActive ? "bg-gray-100 text-gray-1000" : "text-gray-900"
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
        )}
      </header>

      {/*
       * Both of these were inline header controls at first. A 375px header has
       * room for the wordmark, one wallet control and the menu button — nothing
       * more — so anything conditional lives in a full-width strip instead,
       * where there is also space to say what to do about it.
       */}
      <NetworkBanner />

      {!contracts.configured && (
        <div className="border-b border-amber/25 bg-amber/5 px-4 py-2.5 text-center text-xs leading-relaxed text-amber sm:px-6">
          Contract addresses are not configured for {chainName(contracts.chainId)}. Deploy the
          contracts, then paste the addresses into{" "}
          <Link to="/settings" className="underline decoration-amber/40 underline-offset-2">
            Settings
          </Link>{" "}
          or set <code className="mono">VITE_REGISTRY_ADDRESS</code> and{" "}
          <code className="mono">VITE_VAULT_ADDRESS</code> in <code className="mono">.env</code>.
        </div>
      )}

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-12">{children}</main>

      <footer className="border-t border-gray-200 px-4 py-8 pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-6">
        <div className="mx-auto max-w-6xl">
          <Disclaimer variant="compact" />
          <p className="mt-4 font-mono text-[11px] text-gray-600">
            todder · bequest protocol · hashkey chain · gas paid in HSK
          </p>
        </div>
      </footer>
    </div>
  );
}

/** Wrong-network prompt. Silent unless a wallet is connected to the wrong chain. */
function NetworkBanner() {
  const { isConnected } = useAccount();
  const walletChainId = useChainId();
  const target = useTargetChain();
  const { switchChain, isPending } = useSwitchChain();

  if (!isConnected || walletChainId === target.id) return null;

  return (
    <div className="border-b border-red/25 bg-red/[0.06] px-4 py-2.5 sm:px-6">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-3 gap-y-2 text-center">
        <span className="text-xs leading-relaxed text-red">
          Your wallet is on {chainName(walletChainId)}. Todder runs on {target.name}.
        </span>
        <button
          className="btn-danger h-8 px-3 text-[12px]"
          disabled={isPending}
          onClick={() => switchChain({ chainId: target.id })}
        >
          {isPending ? "Switching…" : "Switch network"}
        </button>
      </div>
    </div>
  );
}

/**
 * Wordmark glyph: a bracket closing on a dot — a key held, then released.
 * Drawn on a 26-unit grid rather than scaled up from a smaller one, so the
 * 1px container hairline stays exactly 1px instead of blurring to 1.4.
 */
function Mark() {
  return (
    <svg
      width="26"
      height="26"
      viewBox="0 0 26 26"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect x="0.5" y="0.5" width="25" height="25" rx="6" stroke="#2e2e2e" />
      <path d="M7 6.5v13" stroke="#ededed" strokeWidth="2" strokeLinecap="round" />
      <circle cx="16.5" cy="13" r="2.9" fill="#ededed" />
    </svg>
  );
}

/** Pre-1.0 marker. Deliberately quiet — it labels the product, it isn't a CTA. */
function BetaBadge() {
  return (
    <span className="shrink-0 rounded-full border border-gray-400 bg-gray-100 px-1.5 py-[3px] font-mono text-[9px] leading-none tracking-[0.1em] text-gray-900 uppercase">
      Beta
    </span>
  );
}

function MenuIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M2 4.5h12M2 11.5h12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M3.5 3.5l9 9m0-9l-9 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}
