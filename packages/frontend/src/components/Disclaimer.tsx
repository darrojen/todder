/**
 * Non-negotiable legal disclaimer. Bequest moves tokens according to code; it
 * is not a will and has no standing with any probate court.
 */
export function Disclaimer({ variant = "full" }: { variant?: "full" | "compact" }) {
  if (variant === "compact") {
    return (
      <p className="text-xs leading-relaxed text-ink-400">
        <span className="font-medium text-amber-warn">Not a legal will.</span> Bequest is a crypto-native
        tool that moves on-chain assets by smart contract. It does not create, replace, or satisfy a
        legally recognised will, trust, or estate plan.
      </p>
    );
  }

  return (
    <div className="panel border-amber-warn/25 bg-amber-warn/5 p-4">
      <h3 className="mb-2 text-sm font-semibold text-amber-warn">
        This is not a legal substitute for a will
      </h3>
      <ul className="space-y-1.5 text-xs leading-relaxed text-ink-300">
        <li>
          Bequest distributes <strong>on-chain assets only</strong>, by smart contract, to the wallet
          addresses you register. It has no authority over bank accounts, property, or anything off-chain.
        </li>
        <li>
          It does not create or replace a legally recognised will, trust, or estate plan, and it carries no
          standing in any probate court. Consult a qualified attorney for actual estate planning.
        </li>
        <li>
          Distribution is triggered by <strong>missed check-ins, not by proof of death</strong>. A long
          hospital stay, lost phone, or lost keys can trigger it. Choose your interval and lock period with
          that in mind.
        </li>
        <li>
          If your Kin lose access to their registered wallets, their shares are unrecoverable. Nobody —
          including the protocol authors — can reverse a distribution.
        </li>
        <li>
          Verification depends on a trusted off-chain relayer. See{" "}
          <code className="mono text-ink-200">docs/TRUST_MODEL.md</code> for exactly what that means.
        </li>
      </ul>
    </div>
  );
}
