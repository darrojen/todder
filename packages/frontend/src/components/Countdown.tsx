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
        <div className="eyebrow">{label}</div>
        <div className="mt-1.5 font-mono text-xl text-gray-600 sm:text-2xl">—</div>
      </div>
    );
  }

  const remaining = target - now;
  const elapsed = remaining <= 0;
  const urgent = !elapsed && remaining < urgentBelowSeconds;

  return (
    <div>
      <div className="eyebrow">{label}</div>
      <div
        className={`mt-1.5 font-mono text-xl tabular-nums sm:text-2xl ${
          elapsed ? "text-red" : urgent ? "text-amber" : "text-gray-1000"
        }`}
      >
        {elapsed ? "elapsed" : formatDuration(remaining)}
      </div>
      <div className="mt-1 font-mono text-[11px] text-gray-600">
        {new Date(target * 1000).toLocaleString()}
      </div>
    </div>
  );
}
