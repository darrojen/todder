/**
 * Non-negotiable legal disclaimer. Bequest moves tokens according to code; it
 * is not a will and has no standing with any probate court.
 */
export function Disclaimer({ variant = "full" }: { variant?: "full" | "compact" }) {
  if (variant === "compact") {
    return (
      <p className="max-w-3xl text-xs leading-relaxed text-gray-600">
        <span className="font-medium text-amber">Not a legal will.</span> Bequest is a crypto-native
        tool that moves on-chain assets by smart contract. It does not create, replace, or satisfy a
        legally recognised will, trust, or estate plan.
      </p>
    );
  }

  return (
    <div className="rounded-lg border border-amber/25 bg-amber/[0.04] p-4 sm:p-5">
      <div className="mb-3 flex items-center gap-2">
        <WarnIcon />
        <h3 className="text-sm font-medium text-amber">
          This is not a legal substitute for a will
        </h3>
      </div>
      <ul className="space-y-2 text-xs leading-relaxed text-gray-900">
        <li>
          Bequest distributes <strong className="text-gray-1000">on-chain assets only</strong>, by
          smart contract, to the wallet addresses you register. It has no authority over bank
          accounts, property, or anything off-chain.
        </li>
        <li>
          It does not create or replace a legally recognised will, trust, or estate plan, and it
          carries no standing in any probate court. Consult a qualified attorney for actual estate
          planning.
        </li>
        <li>
          Distribution is triggered by{" "}
          <strong className="text-gray-1000">missed check-ins, not by proof of death</strong>. A long
          hospital stay, lost phone, or lost keys can trigger it. Choose your interval and lock
          period with that in mind.
        </li>
        <li>
          If your Kin lose access to their registered wallets, their shares are unrecoverable.
          Nobody — including the protocol authors — can reverse a distribution.
        </li>
        <li>
          Verification depends on a trusted off-chain relayer. See{" "}
          <code className="mono text-gray-1000">docs/TRUST_MODEL.md</code> for exactly what that
          means.
        </li>
      </ul>
    </div>
  );
}

function WarnIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      aria-hidden="true"
      className="shrink-0 text-amber"
    >
      <path d="M7 1.5 13 12.5H1L7 1.5Z" stroke="currentColor" strokeWidth="1.2" />
      <path d="M7 5.5v3.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <circle cx="7" cy="10.6" r="0.7" fill="currentColor" />
    </svg>
  );
}
