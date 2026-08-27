import { Link } from "react-router-dom";
import { Disclaimer } from "../components/Disclaimer";

const STEPS = [
  {
    state: "Active",
    dot: "bg-green",
    title: "You check in",
    body: "Prove you're well on your own schedule — a button press, or a code delivered half by phone and half by email. Your assets stay fully yours to move.",
  },
  {
    state: "Locked",
    dot: "bg-amber",
    title: "You miss a check-in",
    body: "The vault freezes. You can't withdraw, and neither can anyone else. A second verification goes out automatically — a voice call, an SMS, an email. You have the whole lock period to answer.",
  },
  {
    state: "Distributable",
    dot: "bg-red",
    title: "The lock period expires",
    body: "Your Kin can each claim their share independently, from their own wallets. No executor, no court, no single transaction that has to work for everyone at once.",
  },
];

const FACTS = [
  {
    title: "Two-factor proof of life",
    body: (
      <>
        A six-digit code is split in half: the first three digits arrive by voice call and SMS, the
        last three by email. Neither message alone is enough. An attacker needs your phone{" "}
        <em>and</em> your inbox to fake a check-in — and faking one only keeps your assets frozen in
        place, never releases them.
      </>
    ),
  },
  {
    title: "Shares that actually add up",
    body: (
      <>
        Name as many beneficiaries as you like; their percentages must total 100%. When distribution
        opens, the vault snapshots each asset's balance, so the first person to claim can never
        shrink what's owed to the last.
      </>
    ),
  },
];

/*
 * skills.sh opens with a block-character banner in the mono face. Every row is
 * the same character width, so it scales by font-size alone and one <pre>
 * covers every breakpoint. See `.ascii` in index.css for the font stack — Geist
 * Mono has no box-drawing glyphs, and a per-glyph fallback would misalign the
 * columns.
 */
const BANNER = [
  "████████╗ ██████╗ ██████╗ ██████╗ ███████╗██████╗ ",
  "╚══██╔══╝██╔═══██╗██╔══██╗██╔══██╗██╔════╝██╔══██╗",
  "   ██║   ██║   ██║██║  ██║██║  ██║█████╗  ██████╔╝",
  "   ██║   ██║   ██║██║  ██║██║  ██║██╔══╝  ██╔══██╗",
  "   ██║   ╚██████╔╝██████╔╝██████╔╝███████╗██║  ██║",
  "   ╚═╝    ╚═════╝ ╚═════╝ ╚═════╝ ╚══════╝╚═╝  ╚═╝",
].join("\n");

export function Landing() {
  return (
    <div className="space-y-16 sm:space-y-24">
      {/* ------------------------------------------------------------- hero */}
      <section className="relative">
        <div
          className="grid-fade pointer-events-none absolute -inset-x-4 -top-16 bottom-0 sm:-inset-x-6"
          aria-hidden="true"
        />

        <div className="relative max-w-3xl">
          <pre
            className="ascii mb-8 text-[6.5px] text-gray-500 sm:text-[10px] md:text-[13px]"
            aria-label="Todder"
          >
            {BANNER}
          </pre>

          <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-gray-400 bg-gray-100 px-3 py-1">
            <span className="h-1.5 w-1.5 rounded-full bg-green" />
            <span className="font-mono text-[11px] text-gray-900">
              digital inheritance · hashkey chain
            </span>
          </div>

          <h1 className="text-[32px] leading-[1.08] font-semibold tracking-[-0.03em] text-gray-1000 sm:text-6xl sm:leading-[1.05]">
            Your keys outlive you.
            <br />
            <span className="text-gray-600">Your assets shouldn't.</span>
          </h1>

          <p className="mt-6 max-w-2xl text-base leading-relaxed text-gray-900 sm:text-lg">
            Most crypto lost to death isn't stolen — it's simply unreachable. Bequest escrows your
            assets behind a recurring proof of life. Keep checking in and nothing changes. Stop, and
            your named beneficiaries can claim exactly the shares you set.
          </p>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Link to="/register" className="btn-primary w-full sm:w-auto">
              Create a plan
            </Link>
            <Link to="/claim" className="btn-secondary w-full sm:w-auto">
              I'm a beneficiary
            </Link>
          </div>
        </div>
      </section>

      {/* -------------------------------------------------------- lifecycle */}
      <section>
        <SectionHead index="01" title="How it works" />
        <div className="grid gap-px overflow-hidden rounded-lg border border-gray-200 bg-gray-200 sm:grid-cols-3">
          {STEPS.map((step, index) => (
            <div key={step.state} className="bg-surface p-5 sm:p-6">
              <div className="mb-4 flex items-center justify-between">
                <span className="inline-flex items-center gap-2">
                  <span className={`h-1.5 w-1.5 rounded-full ${step.dot}`} />
                  <span className="font-mono text-[11px] text-gray-900">{step.state}</span>
                </span>
                <span className="font-mono text-[11px] text-gray-500">0{index + 1}</span>
              </div>
              <h3 className="mb-2 text-[15px] font-medium text-gray-1000">{step.title}</h3>
              <p className="text-[13px] leading-relaxed text-gray-900">{step.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ---------------------------------------------------------- details */}
      <section>
        <SectionHead index="02" title="Why it holds up" />
        <div className="grid gap-px overflow-hidden rounded-lg border border-gray-200 bg-gray-200 sm:grid-cols-2">
          {FACTS.map((fact) => (
            <div key={fact.title} className="bg-surface p-5 sm:p-6">
              <h3 className="mb-2 text-[15px] font-medium text-gray-1000">{fact.title}</h3>
              <p className="text-[13px] leading-relaxed text-gray-900">{fact.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ------------------------------------------------------- quickstart */}
      <section>
        <SectionHead index="03" title="Run it yourself" />
        <div className="terminal">
          {[
            "git clone https://github.com/darrojen/todder && cd todder",
            "npm install",
            "npx hardhat node          # terminal 1",
            "npm run deploy:local -w contracts",
            "npm run dev               # backend + frontend",
          ].map((line) => (
            <div key={line} className="flex gap-2 whitespace-pre">
              <span className="shrink-0 text-gray-500 select-none">$</span>
              <span className="text-gray-1000">{line}</span>
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs leading-relaxed text-gray-600">
          Verification runs in mock mode by default, so the whole lifecycle is demoable with no
          Twilio or email keys — every code is printed to the backend console and returned in the
          API response.
        </p>
      </section>

      <section>
        <Disclaimer />
      </section>
    </div>
  );
}

function SectionHead({ index, title }: { index: string; title: string }) {
  return (
    <div className="mb-5 flex items-center gap-3">
      <span className="font-mono text-[11px] text-gray-500">{index}</span>
      <h2 className="text-sm font-medium text-gray-1000">{title}</h2>
      <span className="h-px flex-1 bg-gray-200" />
    </div>
  );
}
