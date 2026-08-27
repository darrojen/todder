import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAccount, useBalance, useChainId, useDisconnect, useSwitchChain } from "wagmi";
import { formatUnits } from "viem";

import { WalletModal } from "./WalletModal";
import { chainName } from "../chains";
import { shortAddress } from "../lib/format";
import { useTargetChain } from "../settings";

export function ConnectButton() {
  const { address, isConnected, connector } = useAccount();
  const { disconnect } = useDisconnect();
  const chainId = useChainId();
  const target = useTargetChain();
  const { switchChain, isPending: switching } = useSwitchChain();
  const { data: balance } = useBalance({ address });

  const [pickerOpen, setPickerOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Close the sheet the moment a wallet connects, however that happened —
  // including a wallet that reconnects itself on load.
  useEffect(() => {
    if (isConnected) setPickerOpen(false);
  }, [isConnected]);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);

  /*
   * Dismiss the dropdown on an outside click or Escape. Deliberately a
   * document-level listener rather than a `fixed inset-0` click-catcher: this
   * component renders inside the sticky header, whose `backdrop-blur` makes it a
   * containing block for fixed descendants, so such a catcher would only cover
   * the 56px header strip.
   */
  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: Event) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenuOpen(false);
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  if (!isConnected) {
    return (
      <>
        <button className="btn-primary px-3 sm:px-4" onClick={() => setPickerOpen(true)}>
          Connect
        </button>
        <WalletModal open={pickerOpen} onClose={() => setPickerOpen(false)} />
      </>
    );
  }

  const wrongChain = chainId !== target.id;
  const formattedBalance = balance
    ? `${Number(formatUnits(balance.value, balance.decimals)).toFixed(4)} ${balance.symbol}`
    : "—";

  /*
   * Just the chip. The wrong-network prompt lives in a full-width banner under
   * the header — two controls plus the menu button do not fit a 375px row, and
   * a strip has room to name both networks.
   */
  return (
    <div className="relative" ref={menuRef}>
      <button
        className="btn-secondary gap-2 px-2.5 sm:px-3"
        onClick={() => setMenuOpen((v) => !v)}
        aria-expanded={menuOpen}
      >
        <span
          className={`h-1.5 w-1.5 shrink-0 rounded-full ${wrongChain ? "bg-red" : "bg-green"}`}
        />
        <span className="font-mono text-[13px]">{shortAddress(address)}</span>
      </button>

      {menuOpen && (
        <div className="panel absolute right-0 z-50 mt-2 w-[min(16rem,calc(100vw-2rem))] p-1">
          <div className="border-b border-gray-200 px-3 py-2.5">
            <div className="eyebrow">
              {chainName(chainId)}
              {connector?.name ? ` · ${connector.name}` : ""}
            </div>
            <div className="mt-1 font-mono text-sm text-gray-1000">{formattedBalance}</div>
            <div className="mt-1.5 font-mono text-[11px] break-all text-gray-600">{address}</div>
          </div>

          {wrongChain && (
            <button
              className="btn-ghost w-full justify-start px-3 text-red hover:bg-red/10 hover:text-red"
              disabled={switching}
              onClick={() => switchChain({ chainId: target.id })}
            >
              {switching ? "Switching…" : `Switch to ${target.name}`}
            </button>
          )}

          <button
            className="btn-ghost w-full justify-start px-3"
            onClick={() => {
              if (address) navigator.clipboard?.writeText(address);
              setCopied(true);
            }}
          >
            {copied ? "Copied" : "Copy address"}
          </button>

          <Link
            to="/settings"
            className="btn-ghost w-full justify-start px-3"
            onClick={() => setMenuOpen(false)}
          >
            Settings
          </Link>

          <button
            className="btn-ghost w-full justify-start px-3 text-red hover:bg-red/10 hover:text-red"
            onClick={() => {
              setMenuOpen(false);
              disconnect();
            }}
          >
            Disconnect
          </button>
        </div>
      )}
    </div>
  );
}
