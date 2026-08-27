# Todder — Bequest

**Blockchain-based digital inheritance & asset distribution on HashKey Chain.**

Most crypto lost to death isn't stolen — it's simply unreachable. Bequest escrows an owner's
assets behind a recurring proof of life. Keep checking in and nothing changes. Stop checking in,
and after a grace period the beneficiaries you named ("Kin") can each claim exactly the share you
set, independently, from their own wallets.

> **This is not a legal will.** It moves tokens; it has no legal standing and is not a substitute
> for estate planning. See [Disclaimers](#disclaimers) and [docs/TRUST_MODEL.md](docs/TRUST_MODEL.md).

---

## The lifecycle

```
                 ┌──────────────────────── checkIn() / relayerCheckIn() ───────────────────────┐
                 │                                                                             │
                 ▼                                                                             │
  register()  ┌──────────┐   checkInInterval elapses    ┌──────────┐   lockPeriod elapses   ┌───┴──────────────┐
 ───────────▶ │  ACTIVE  │ ───────────────────────────▶ │  LOCKED  │ ─────────────────────▶ │  DISTRIBUTABLE   │
              └──────────┘                              └──────────┘                        └──────────────────┘
            deposits + withdrawals              withdrawals frozen                    Kin claim their shares
            fully under owner control           2nd verification auto-fires           (final — no way back)
```

**Active** — the owner deposits and withdraws freely. Each check-in resets the clock.

**Locked** — a deadline passed. The vault freezes: the owner cannot withdraw and no one else can
touch anything. A second verification attempt fires automatically. Verify at any point during the
lock period and the plan returns to Active with nothing lost.

**Distributable** — the lock period expired in silence. Each Kin can now claim their percentage.
This state is final.

Critically, **state is derived from timestamps**, not stored and updated. `previewState(owner)`
computes the truth from `lastCheckIn`, `checkInInterval` and `lockPeriod` on every read, so
correctness never depends on anyone paying gas to advance a state machine. `poke()` exists only to
*materialise* an already-true transition and emit the event that off-chain indexers watch.

---

## Two-factor proof of life

A 6-digit code is split across channels so no single compromised channel is enough:

| Channel | Delivers | Transport |
|---|---|---|
| Phone | first 3 digits | Twilio **voice call** that reads the digits aloud, plus an SMS |
| Email | last 3 digits | transactional email |

The owner enters both halves. The verification module is pluggable (`packages/backend/src/channels/`)
and degrades gracefully: register only a phone, or only an email, and that single channel receives
the **full** code instead of a half.

Faking a check-in only keeps assets frozen in the owner's own vault — it can never release them.
The failure modes are deliberately asymmetric; see the trust model.

---

## Architecture

```
packages/
├── contracts/          Solidity 0.8.24 · Hardhat · OpenZeppelin 5
│   ├── BequestRegistry.sol   plans, Kin shares, the derived state machine, RELAYER_ROLE
│   ├── BequestVault.sol      native + ERC-20 escrow, freeze-on-lock, snapshotted claims
│   └── test/Bequest.test.ts  31 tests
│
├── backend/            Node · Express · TypeScript
│   ├── verification.ts       split-code issue + verify, then bridge to chain
│   ├── channels/             mock | twilio (voice + SMS) | email — pluggable
│   ├── watcher.ts            polls plans, fires scheduled + escalation codes, pokes the chain
│   └── chain.ts              relayer wallet — the one trusted component
│
└── frontend/           Vite · React 18 · TypeScript · wagmi 3 + viem · Tailwind v4
    └── pages/          Landing · Register · Dashboard · Verify · Claim
```

### Design decisions worth calling out

**Contact details never touch the chain.** A public contract storing phone numbers and email
addresses is a permanent doxx vector. The chain holds only `keccak256(contact ‖ salt)` as a
commitment; plaintext lives in the backend. On-chain observers learn nothing.

**Contact registration requires the owner's signature.** The backend verifies via
`ethers.verifyMessage` that the address claiming a phone/email actually signed for it — otherwise
anyone could overwrite an owner's contact info and have the verification codes delivered to
themselves.

**Balances are snapshotted at the first claim per asset.** Computing each Kin's share against the
*live* vault balance is a real bug: the first claimer shrinks the pool and everyone after is
underpaid. With 100 HSK split 60/40, a naive implementation pays the second Kin 40% of the
remaining 40 = 16 instead of 40. There's a test named after exactly this.

**Rounding dust stays in the vault.** Shares are basis points; `3333 + 3333 + 3334` of 100 wei
leaves 1 wei behind rather than letting the last claimer overdraw.

**Pausing can never block claims.** `claim()` is deliberately not `whenNotPaused` — an admin
pause must not be able to strand a beneficiary's inheritance.

**N beneficiaries, not a fixed number.** Dynamic arrays, `MAX_KIN = 50` as a gas sanity bound,
shares validated to sum to exactly `10_000` bps.

---

## HashKey Chain networks

HSK Chain is an OP Stack L2. **The native gas token is HSK, not ETH** — "native asset" everywhere
in this app means HSK.

| | Testnet | Mainnet |
|---|---|---|
| Chain ID | `133` | `177` |
| RPC | `https://testnet.hsk.xyz` | `https://mainnet.hsk.xyz` |
| Explorer | `https://hashkeychain-testnet-explorer.alt.technology` | `https://explorer.hsk.xyz` |
| Currency | HSK (18 decimals) | HSK (18 decimals) |

---

## Quickstart

Requires Node ≥ 20.

```bash
npm install
```

```bash
cp .env.example .env
```

`MOCK_MODE=true` is the default, so **the entire flow runs with zero third-party accounts** —
verification codes are printed to the backend console and returned in the API response.

### 1. Run the contract tests

```bash
npm test
```

31 tests covering share validation, the full Active→Locked→Active recovery, Active→Locked→
Distributable escalation, escalation with no `poke()` at all, withdrawal freeze/unfreeze, N-way
claim math with dust, non-Kin and double-claim rejection, relayer-only enforcement, reentrancy, and
pause-never-blocks-claims.

### 2. Start a local chain

```bash
npm run node
```

### 3. Deploy (new terminal)

```bash
npm run deploy:local
```

This deploys the registry, the vault, and a `MockERC20` demo token, grants `RELAYER_ROLE` to your
relayer wallet, writes `packages/contracts/deployments/localhost.json`, and prints the exact `.env`
lines to paste back — `REGISTRY_ADDRESS`, `VAULT_ADDRESS`, `VITE_REGISTRY_ADDRESS`,
`VITE_VAULT_ADDRESS`, `VITE_DEMO_TOKEN_ADDRESS`.

### 4. Start the backend

```bash
npm run dev:backend
```

Serves on `:8787`. `GET /health` reports whether mock mode is on and whether the relayer is
authorised on-chain.

### 5. Start the frontend

```bash
npm run dev:frontend
```

Open the printed URL and hit **Connect**.

#### Wallets

The picker is not a hard-coded list. Every browser-extension wallet that announces itself over
**EIP-6963** shows up automatically under *Detected*, with the name and icon it published —
MetaMask, Rabby, Phantom, OKX, Brave, Trust and anything else that implements the standard. Wallets
that only inject `window.ethereum` without announcing still work through a generic fallback entry.

Two remote options round it out:

| Option | Needs | Covers |
|---|---|---|
| Coinbase Wallet | nothing | extension, mobile app, and Coinbase smart wallet |
| WalletConnect | `VITE_WALLETCONNECT_PROJECT_ID` from [cloud.reown.com](https://cloud.reown.com) | phone wallets by QR — Trust, Rainbow, Zerion, MetaMask Mobile, Ledger Live… |

Leave the project id blank and the WalletConnect row is simply hidden; nothing else changes.

HashKey Chain is a custom network, so connecting passes the target chain id in the handshake — your
wallet is asked to add or switch to chain 133 (or 31337 locally, if you set `VITE_CHAIN_ID`) right
then, rather than leaving you on Ethereum mainnet reading a "wrong network" banner. If you decline,
the header shows a **Switch network** button that asks again.


### 6. Verify the whole thing end to end

With the node, the deployment, and the backend all up:

```bash
npm run e2e:local
```

This walks the entire product without a browser — signed contact registration (including a rejected
forged signature), plan registration, native + ERC-20 deposits, a real split-code 2FA round trip
through the backend and relayer, a rejected wrong code, a rejected replay, a missed deadline with
withdrawals and claims both blocked, recovery back to Active, escalation to Distributable, the
`BecameDistributable` event from a permissionless `poke()`, and both Kin claiming exact shares with
the snapshot assertion. 15 steps, all asserted.

---

## Demo script

Fastest convincing walkthrough — pick the **"2 minutes (demo)"** check-in interval and a short lock
period at registration so the whole lifecycle fits in a few minutes.

1. **Register.** `/register` — sign your contact details (step 1 asks your wallet for a signature,
   not a transaction), pick the demo interval, add two Kin at 60% / 40%, register.
2. **Deposit.** `/dashboard` — deposit some HSK. Note the escrowed balance and the two countdowns.
3. **Check in.** Hit *"I'm alive — check in now"* and watch the deadline reset. This path uses no
   backend and no relayer at all.
4. **Two-factor.** Hit *"Send me a 2FA code"*, then go to `/verify`. In mock mode the panel shows
   the full code and both halves inline. Enter the phone half and the email half; the backend
   verifies and the relayer submits `relayerCheckIn`. The tx hash comes back in the UI.
5. **Freeze it.** Let the interval elapse (or fast-forward local time — see below). Reload the
   dashboard: state is **Locked**, a warning banner appears, *Withdraw* is disabled, and the
   distribution countdown is running.
6. **Recover.** Verify again → back to **Active**, nothing lost. Then let it lock again.
7. **Distribute.** Let the lock period expire. State becomes **Distributable** — final.
8. **Claim.** Switch your wallet to the first Kin address, open `/claim`, paste the owner's
   address. It shows *your share: 60.00%* and the claimable amount. Claim it. Switch to the second
   Kin and claim — and note it still shows the full 40% of the **original** balance, not 40% of
   what's left. That's the snapshot.

To fast-forward a local chain instead of waiting:

```bash
curl -X POST http://127.0.0.1:8545 -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"evm_increaseTime","params":[200]}'
```

```bash
curl -X POST http://127.0.0.1:8545 -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":2,"method":"evm_mine","params":[]}'
```

---

## Deploying to HSK testnet

Fund a testnet wallet with HSK, then:

```bash
npm run deploy:testnet
```

Paste the printed addresses into `.env`, restart the backend and frontend, and switch your wallet
to chain 133. The deploy script grants `RELAYER_ROLE` to the address derived from
`RELAYER_PRIVATE_KEY`; that wallet also needs a little HSK for gas.

## Going live with real messaging

Set `MOCK_MODE=false` and supply whichever channels you want. Each is independent — configure the
phone side, the email side, or both:

- **Phone** — `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`. Sends a voice call
  whose TwiML reads the digits aloud (spaced and repeated) *and* an SMS with the same half.
- **Email** — `RESEND_API_KEY`, `EMAIL_FROM`.

Any channel left unconfigured falls back to the mock implementation and logs to the console rather
than silently failing.

---

## API

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/health` | mock mode, relayer address, relayer authorisation |
| `GET` | `/api/config` | chain id, contract addresses, configured channels |
| `GET` | `/api/owners/contact-message` | the exact string the owner must sign |
| `POST` | `/api/owners/contact` | bind phone/email to an address (signature required), returns `contactHash` |
| `GET` | `/api/owners/:address` | combined on-chain state + off-chain channel status |
| `POST` | `/api/verify/initiate` | issue and deliver a split code (rate-limited) |
| `POST` | `/api/verify/submit` | verify the code, then `relayerCheckIn` on-chain (rate-limited) |

Verification codes are compared with `timingSafeEqual`, expire after `CODE_TTL_MINUTES`, and are
capped at `MAX_CODE_ATTEMPTS`. A challenge is consumed before the chain call and **re-opened if
that call fails**, so a dropped RPC doesn't cost the owner their code.

---

## Contract reference

### BequestRegistry

| Function | Access | Notes |
|---|---|---|
| `register(interval, lockPeriod, kin[], sharesBps[], contactHash)` | anyone | shares must total `10_000`; no dupes, no zero addresses, owner can't be their own Kin |
| `checkIn()` | owner | valid while Active or Locked; needs no relayer |
| `relayerCheckIn(owner)` | `RELAYER_ROLE` | identical effect — the trust boundary |
| `poke(owner)` / `pokeMany(owners[])` | anyone | materialises elapsed transitions and emits events |
| `previewState(owner)` | view | the derived truth; free and always correct |
| `deadlinesOf(owner)` | view | `(checkInDeadline, distributableAt)` |
| `updateKin` / `updateSchedule` / `updateContactHash` | owner | **Active only** |
| `pause` / `unpause` | admin | never blocks claims |

Events: `Registered`, `CheckedIn`, `Locked`, `Reactivated`, `BecameDistributable`, `KinUpdated`,
`ScheduleUpdated`, `ContactHashUpdated` — one per transition, for off-chain indexing.

### BequestVault

| Function | Access | Notes |
|---|---|---|
| `depositNative()` / `depositERC20(token, amount)` | anyone | allowed while Active or Locked; credits the amount *actually received*, so fee-on-transfer tokens can't corrupt accounting |
| `withdraw(asset, amount)` | owner | **Active only** — this is the freeze |
| `claim(owner, asset)` | registered Kin | requires Distributable; snapshots on first claim; one claim per Kin per asset |
| `claimAll(owner)` | registered Kin | every asset in one transaction |
| `claimableOf(owner, asset, kin)` | view | what a specific Kin can take right now |

`address(0)` is the sentinel for the native asset (HSK).

---

## Disclaimers

Surfaced in the UI on the landing page and again in the registration flow, not buried here:

- **Not a legal will.** No legal standing, no probate, no executor. Consult a lawyer for actual
  estate planning.
- **Triggered by missed check-ins, not proof of death.** Hospitalisation, a lost phone, or travel
  look identical to this protocol. Size your lock period accordingly.
- **A lost beneficiary key is a lost share.** No recovery, no admin override.
- **The relayer is trusted** to report successful verifications. It can withhold a check-in; it
  can never cause a distribution the on-chain clock didn't already allow, and your own `checkIn()`
  bypasses it entirely. Full detail: [docs/TRUST_MODEL.md](docs/TRUST_MODEL.md).

---

## License

MIT
