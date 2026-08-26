import type { StateName } from "../lib/format";

const STYLES: Record<StateName, { dot: string; text: string; ring: string; blurb: string }> = {
  None: {
    dot: "bg-ink-500",
    text: "text-ink-300",
    ring: "border-ink-700",
    blurb: "No plan registered for this address.",
  },
  Active: {
    dot: "bg-sage-400",
    text: "text-sage-400",
    ring: "border-sage-400/30",
    blurb: "Checking in on schedule. Assets are yours to move freely.",
  },
  Locked: {
    dot: "bg-amber-warn animate-pulse",
    text: "text-amber-warn",
    ring: "border-amber-warn/40",
    blurb: "A check-in was missed. Assets are frozen and a second verification is in flight.",
  },
  Distributable: {
    dot: "bg-crimson",
    text: "text-crimson",
    ring: "border-crimson/40",
    blurb: "The lock period expired without verification. Kin may now claim their shares.",
  },
};

export function StateBadge({ state, showBlurb = false }: { state: StateName; showBlurb?: boolean }) {
  const style = STYLES[state];
  return (
    <div>
      <span
        className={`inline-flex items-center gap-2 rounded-full border ${style.ring} bg-ink-900/60 px-3 py-1 text-xs font-medium ${style.text}`}
      >
        <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
        {state}
      </span>
      {showBlurb && <p className="mt-2 text-sm text-ink-300">{style.blurb}</p>}
    </div>
  );
}
