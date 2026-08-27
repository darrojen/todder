import type { StateName } from "../lib/format";

/*
 * Monochrome status pill: the coloured dot carries the state, the label stays
 * high-contrast grey. Colour is signal, not decoration.
 */
const STYLES: Record<StateName, { dot: string; blurb: string }> = {
  None: {
    dot: "bg-gray-600",
    blurb: "No plan registered for this address.",
  },
  Active: {
    dot: "bg-green",
    blurb: "Checking in on schedule. Assets are yours to move freely.",
  },
  Locked: {
    dot: "bg-amber animate-pulse",
    blurb: "A check-in was missed. Assets are frozen and a second verification is in flight.",
  },
  Distributable: {
    dot: "bg-red",
    blurb: "The lock period expired without verification. Kin may now claim their shares.",
  },
};

export function StateBadge({ state, showBlurb = false }: { state: StateName; showBlurb?: boolean }) {
  const style = STYLES[state];
  return (
    <div>
      <span className="inline-flex items-center gap-2 rounded-full border border-gray-400 bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-1000">
        <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
        {state}
      </span>
      {showBlurb && <p className="mt-2 text-sm text-gray-900">{style.blurb}</p>}
    </div>
  );
}
