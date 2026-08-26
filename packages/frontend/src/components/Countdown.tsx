import { useEffect, useState } from "react";
import { formatDuration } from "../lib/format";

/**
 * Live countdown to a unix timestamp. Ticks locally each second so the number
 * moves without hammering the RPC.
 */
export function Countdown({
  target,
  label,
  urgentBelowSeconds = 3_600,
}: {
  target: number;
  label: string;
  urgentBelowSeconds?: number;
}) {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));

  useEffect(() => {
    const id = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1_000);
    return () => clearInterval(id);
  }, []);

  if (!target) {
    return (
      <div>
        <div className="label mb-0">{label}</div>
        <div className="font-display text-2xl text-ink-400">—</div>
      </div>
    );
  }

  const remaining = target - now;
  const elapsed = remaining <= 0;
  const urgent = !elapsed && remaining < urgentBelowSeconds;

  return (
    <div>
      <div className="label mb-0">{label}</div>
      <div
        className={`font-display text-2xl tabular-nums ${
          elapsed ? "text-crimson" : urgent ? "text-amber-warn" : "text-ink-50"
        }`}
      >
        {elapsed ? "elapsed" : formatDuration(remaining)}
      </div>
      <div className="mono mt-0.5 text-ink-500">{new Date(target * 1000).toLocaleString()}</div>
    </div>
  );
}
