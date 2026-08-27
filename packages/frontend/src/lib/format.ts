import { formatUnits } from "viem";

/** Human-readable duration from seconds, e.g. "29d 23h" or "4m 12s". */
export function formatDuration(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds)) return "—";
  const s = Math.max(0, Math.floor(totalSeconds));

  const days = Math.floor(s / 86_400);
  const hours = Math.floor((s % 86_400) / 3_600);
  const minutes = Math.floor((s % 3_600) / 60);
  const seconds = s % 60;

  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

export function shortAddress(address?: string): string {
  if (!address) return "—";
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

/**
 * Token amount trimmed for display. `formatUnits` is exact, which means an
 * awkward wei value renders as "1.000000000000000001" — 20 characters that blow
 * out of every fixed-width row and metric tile on a 375px screen. Round for the
 * eye and keep the exact string in a `title` for anyone who needs it.
 */
export function formatAmount(value: bigint, decimals = 18, maxFractionDigits = 6): string {
  const exact = formatUnits(value, decimals);
  const [whole, fraction = ""] = exact.split(".");
  if (!fraction) return whole;

  const trimmed = fraction.slice(0, maxFractionDigits).replace(/0+$/, "");
  if (!trimmed) {
    // Non-zero, but everything visible rounded away — say so rather than lying
    // with a flat "0".
    return value === 0n ? whole : `~${whole}`;
  }
  const truncated = fraction.length > trimmed.length;
  return `${whole}.${trimmed}${truncated ? "…" : ""}`;
}

/** Basis points -> percent string, trimming trailing zeros ("6000" -> "60%"). */
export function bpsToPercent(bps: number | bigint): string {
  const value = Number(bps) / 100;
  return `${parseFloat(value.toFixed(2))}%`;
}

export function percentToBps(percent: string): number {
  const parsed = Number(percent);
  if (!Number.isFinite(parsed)) return 0;
  return Math.round(parsed * 100);
}

export const STATE_NAMES = ["None", "Active", "Locked", "Distributable"] as const;
export type StateName = (typeof STATE_NAMES)[number];

export function stateName(raw: number | bigint | undefined): StateName {
  const index = Number(raw ?? 0);
  return STATE_NAMES[index] ?? "None";
}

/** Common interval presets. Short ones exist so a live demo is watchable. */
export const INTERVAL_PRESETS = [
  { label: "2 minutes (demo)", seconds: 120 },
  { label: "1 hour", seconds: 3_600 },
  { label: "1 day", seconds: 86_400 },
  { label: "7 days", seconds: 604_800 },
  { label: "30 days", seconds: 2_592_000 },
  { label: "90 days", seconds: 7_776_000 },
] as const;

export const LOCK_PRESETS = [
  { label: "2 minutes (demo)", seconds: 120 },
  { label: "1 hour", seconds: 3_600 },
  { label: "1 day", seconds: 86_400 },
  { label: "7 days", seconds: 604_800 },
  { label: "30 days", seconds: 2_592_000 },
] as const;
