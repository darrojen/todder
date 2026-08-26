import { NavLink, Link } from "react-router-dom";
import type { ReactNode } from "react";
import { ConnectButton } from "./ConnectButton";
import { Disclaimer } from "./Disclaimer";
import { contractsConfigured } from "../contracts";

const NAV = [
  { to: "/register", label: "Register" },
  { to: "/dashboard", label: "Dashboard" },
  { to: "/verify", label: "Verify" },
  { to: "/claim", label: "Claim" },
];

export function Layout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-ink-800/80 bg-ink-950/80 backdrop-blur">
        <div className="mx-auto flex w-full max-w-6xl items-center gap-6 px-6 py-4">
          <Link to="/" className="group flex items-baseline gap-2">
            <span className="font-display text-xl font-semibold text-ink-50">Todder</span>
            <span className="text-[10px] tracking-[0.2em] text-brass-400 uppercase">Bequest</span>
          </Link>

          <nav className="hidden gap-1 sm:flex">
            {NAV.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `rounded-md px-3 py-1.5 text-sm transition ${
                    isActive ? "bg-ink-850 text-ink-50" : "text-ink-300 hover:text-ink-100"
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="ml-auto">
            <ConnectButton />
          </div>
        </div>
      </header>

      {!contractsConfigured && (
        <div className="border-b border-crimson/30 bg-crimson/10 px-6 py-2 text-center text-xs text-crimson">
          Contract addresses are not configured. Deploy the contracts, then set{" "}
          <code className="mono">VITE_REGISTRY_ADDRESS</code> and{" "}
          <code className="mono">VITE_VAULT_ADDRESS</code> in the root <code className="mono">.env</code>.
        </div>
      )}

      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-10">{children}</main>

      <footer className="border-t border-ink-800/80 px-6 py-6">
        <div className="mx-auto max-w-6xl">
          <Disclaimer variant="compact" />
          <p className="mt-3 text-[11px] text-ink-500">
            Todder · Bequest protocol · HashKey Chain · gas paid in HSK
          </p>
        </div>
      </footer>
    </div>
  );
}
