import { Link } from "react-router-dom";
import { Disclaimer } from "../components/Disclaimer";

const STEPS = [
  {
    state: "Active",
    tone: "text-sage-400",
    title: "You check in",
    body: "Prove you're well on your own schedule — a button press, or a code delivered half by phone and half by email. Your assets stay fully yours to move.",
  },
  {
    state: "Locked",
    tone: "text-amber-warn",
    title: "You miss a check-in",
    body: "The vault freezes. You can't withdraw, and neither can anyone else. A second verification goes out automatically — a voice call, an SMS, an email. You have the whole lock period to answer.",
  },
  {
    state: "Distributable",
    tone: "text-crimson",
    title: "The lock period expires",
    body: "Your Kin can each claim their share independently, from their own wallets. No executor, no court, no single transaction that has to work for everyone at once.",
  },
];

export function Landing() {
  return (
    <div className="space-y-16">
      <section className="max-w-3xl">
        <p className="mb-3 text-xs tracking-[0.2em] text-brass-400 uppercase">
          Digital inheritance on HashKey Chain
        </p>
        <h1 className="text-5xl leading-[1.05] font-semibold text-ink-50 sm:text-6xl">
          Your keys outlive you.
          <br />
          <span className="text-brass-400">Your assets shouldn't.</span>
        </h1>
        <p className="mt-6 text-lg leading-relaxed text-ink-200">
          Most crypto lost to death isn't stolen — it's simply unreachable. Bequest escrows your assets
          behind a recurring proof of life. Keep checking in and nothing changes. Stop, and your named
          beneficiaries can claim exactly the shares you set.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link to="/register" className="btn-primary">
            Create a plan
          </Link>
          <Link to="/claim" className="btn-ghost">
            I'm a beneficiary
          </Link>
        </div>
      </section>

      <section>
        <h2 className="mb-6 text-sm tracking-[0.15em] text-ink-400 uppercase">How it works</h2>
        <div className="grid gap-4 md:grid-cols-3">
          {STEPS.map((step, index) => (
            <div key={step.state} className="panel p-5">
              <div className="mb-3 flex items-baseline justify-between">
                <span className={`text-xs font-semibold tracking-wide uppercase ${step.tone}`}>
                  {step.state}
                </span>
                <span className="font-display text-3xl text-ink-700">{index + 1}</span>
              </div>
              <h3 className="mb-2 text-lg text-ink-50">{step.title}</h3>
              <p className="text-sm leading-relaxed text-ink-300">{step.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        <div className="panel p-5">
          <h3 className="mb-2 text-lg text-ink-50">Two-factor proof of life</h3>
          <p className="text-sm leading-relaxed text-ink-300">
            A six-digit code is split in half: the first three digits arrive by voice call and SMS, the last
            three by email. Neither message alone is enough. An attacker needs your phone{" "}
            <em>and</em> your inbox to fake a check-in — and faking one only keeps your assets frozen in
            place, never releases them.
          </p>
        </div>
        <div className="panel p-5">
          <h3 className="mb-2 text-lg text-ink-50">Shares that actually add up</h3>
          <p className="text-sm leading-relaxed text-ink-300">
            Name as many beneficiaries as you like; their percentages must total 100%. When distribution
            opens, the vault snapshots each asset's balance, so the first person to claim can never shrink
            what's owed to the last.
          </p>
        </div>
      </section>

      <section>
        <Disclaimer />
      </section>
    </div>
  );
}
