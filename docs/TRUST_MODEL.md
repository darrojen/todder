# Trust Model

This document states plainly what Bequest does and does not guarantee. It exists because the
honest answer to "is this trustless?" is **no, not entirely** — and the part that isn't should be
the first thing a reviewer reads, not something they discover.

---

## The short version

> **The relayer can stop a valid check-in from being recorded. It can never cause a distribution
> that the on-chain clock wasn't already going to allow.**

Everything below expands on that sentence.

---

## What is on-chain (trustless)

These properties hold even if the backend, the relayer, the frontend, and the developers all
disappear or turn hostile:

| Property | Enforced by |
|---|---|
| Only the plan Owner can register, change beneficiaries, change timing, or withdraw | `msg.sender` checks in `BequestRegistry` / `BequestVault` |
| The state (Active / Locked / Distributable) is a pure function of block timestamps | `BequestRegistry._derive()` — no privileged input |
| Assets freeze the moment a check-in deadline passes | `BequestVault.withdraw` requires `previewState == Active` |
| Distribution opens exactly `checkInInterval + lockPeriod` after the last check-in — never sooner | `_derive()` arithmetic |
| Only registered Kin can claim, only their exact `sharesBps`, exactly once per asset | `claim()` + `claimed[][][]` mapping |
| A first claimer cannot shrink what a later claimer is owed | balance snapshot on first claim per asset |
| Nobody — not the Owner, not the admin, not the relayer — can seize a Kin's share | there is no such function |
| Pausing cannot block claims | `claim()` is deliberately not `whenNotPaused` |

The Owner's own `checkIn()` transaction requires **no off-chain component at all**. As long as the
Owner holds their keys and can reach an HSK RPC endpoint, they can keep their plan Active forever
without the backend, the relayer, Twilio, or email existing.

---

## What is off-chain (trusted)

Off-chain identity verification cannot be made trustless without an oracle network. Chainlink
Functions and comparable decentralised oracle services are **not deployed on HashKey Chain**, so
Bequest uses a single trusted relayer wallet. This is the weak point.

### The trust boundary, precisely

The backend does exactly one privileged thing:

```
BequestRegistry.relayerCheckIn(address owner)   // onlyRole(RELAYER_ROLE)
```

It calls this after an Owner successfully returns a two-factor code. That is the entire surface.
`relayerCheckIn` has the same effect as the Owner's own `checkIn()` — it resets `lastCheckIn` and
returns a Locked plan to Active. It cannot do anything else: it cannot change beneficiaries, move
funds, alter timing, or force a distribution.

### What a malicious or broken relayer can do

**It can withhold liveness.** If the relayer is compromised, offline, or simply buggy, a valid
2FA response may never reach the chain. The plan then drifts Active → Locked → Distributable on
schedule, and the Kin become able to claim while the Owner is alive and well.

**It can lie about who verified.** A compromised relayer key can call `relayerCheckIn(owner)`
without any code having been submitted, keeping a plan Active indefinitely. The consequence is
that assets stay frozen in the Owner's vault — the relayer cannot extract them.

### What it cannot do

- It cannot make a plan Distributable earlier than the on-chain clock allows. There is no
  `forceDistribute`. `poke()` is permissionless precisely because it can only materialise a
  transition the timestamps already imply.
- It cannot redirect a payout. Claim destinations are the Kin addresses the Owner registered.
- It cannot read the Owner's contact details from chain — only `keccak256(contact ‖ salt)` is
  stored on-chain, so a chain observer learns nothing about the phone number or email.

### Asymmetry is the design

Note that the two failure modes are not equally bad, and that's intentional:

- Relayer **fails to report** a check-in → premature distribution. Bad.
- Relayer **falsely reports** a check-in → assets stay locked in the Owner's vault. Recoverable.

The Owner's escape hatch covers the first case: calling `checkIn()` directly from their wallet
bypasses the relayer entirely and is always available. An Owner who does not trust the relayer
should simply use the button and never register contact details at all — the protocol works fine
that way, with the 2FA path as pure convenience.

---

## Other honest caveats

**Missed check-ins are not proof of death.** The trigger is silence, not a death certificate. A
long hospital stay, a lost phone, prison, a war zone, or a forgotten password all look identical
to this protocol. That is why the lock period exists, and why Owners should size it generously.

**A lost Kin key is a lost share.** Distribution sends assets to the addresses the Owner recorded.
If a beneficiary loses their key, or the Owner mistyped an address, those funds are unreachable.
There is no recovery path and no admin override — adding one would defeat the point.

**This is not a will.** Bequest has no legal standing. It does not probate an estate, does not
bind executors, does not override intestacy law, and does not handle anything that isn't an
on-chain asset held in this vault. It is a mechanism for moving tokens, not a legal instrument.
Real estate planning still requires a lawyer.

**Contact plaintext lives in the backend.** Phone numbers and emails are stored off-chain by the
verification service. A backend breach leaks that mapping of wallet addresses to contact details.
The chain commitment is a hash, so the chain leaks nothing — but the service itself is a
conventional database with conventional risk.

**Timestamp granularity.** State depends on `block.timestamp`, which HSK Chain sequencers can
nudge by small amounts. Irrelevant at day-scale intervals; do not build a plan with a 30-second
interval and expect precision.

---

## Upgrade path

The relayer is a deliberate v1 simplification, not an architectural dead end. In rough order of
cost:

1. **m-of-n relayers.** Grant `RELAYER_ROLE` to several independent operators and require a
   threshold of attestations before `lastCheckIn` moves. Removes the single point of withholding;
   needs a small quorum contract in front of `relayerCheckIn`.
2. **Attested off-chain verification.** Have the verification service sign its result and submit
   the signature on-chain, so anyone — including the Owner — can relay the attestation. This
   removes the relayer's ability to *withhold* (anyone can submit) while keeping its role as the
   attestor of the 2FA result.
3. **Oracle network.** If a decentralised oracle service deploys on HSK Chain, move the
   verification callback behind it and delete the trusted role. Nothing in the state machine needs
   to change — only who is allowed to call `relayerCheckIn`.
4. **Guardian co-signers.** Independent of the relayer question: let the Owner name guardians who
   can collectively veto a pending distribution, covering the "hospitalised, not dead" case
   socially rather than cryptographically.

---

## Summary for reviewers

Bequest's escrow, state machine, share math, and claim logic are trustless and enforced by
`BequestRegistry` and `BequestVault`. Its *convenience layer* — the phone-and-email proof of life
— depends on a trusted relayer wallet, because identity verification is inherently off-chain and
HSK Chain has no oracle network to decentralise it. The relayer is scoped so that its worst
behaviour is refusing to help, and the Owner always has an unmediated path to prove they are alive.
