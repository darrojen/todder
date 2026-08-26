import { ethers, network } from "hardhat";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";

/**
 * Scripted end-to-end run of the whole product against a local `hardhat node`:
 * register -> deposit -> 2FA verify through the real backend -> miss a deadline
 * -> confirm the freeze -> recover -> escalate to Distributable -> claim.
 *
 * This is the same path the UI walks, minus the browser wallet, so it can be
 * asserted in CI. Requires `hardhat node`, `npm run deploy:local`, and
 * `npm run dev:backend` to be running.
 */

const BACKEND = process.env.VERIFY_BACKEND_URL ?? "http://localhost:8787";
const INTERVAL = 120n;
const LOCK = 120n;
const NATIVE = ethers.ZeroAddress;

const State = { None: 0n, Active: 1n, Locked: 2n, Distributable: 3n };
const names = ["None", "Active", "Locked", "Distributable"];

let step = 0;
function log(message: string) {
  console.log(`\n[${String(++step).padStart(2, "0")}] ${message}`);
}

async function post(pathname: string, body: unknown) {
  const res = await fetch(`${BACKEND}${pathname}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await res.json()) as any;
  if (!res.ok) throw new Error(`POST ${pathname} -> ${res.status} ${JSON.stringify(json)}`);
  return json;
}

async function get(pathname: string) {
  const res = await fetch(`${BACKEND}${pathname}`);
  const json = (await res.json()) as any;
  if (!res.ok) throw new Error(`GET ${pathname} -> ${res.status} ${JSON.stringify(json)}`);
  return json;
}

/** Advance the local chain past a deadline and mine, so timestamps really move. */
async function fastForward(seconds: number) {
  await network.provider.send("evm_increaseTime", [seconds]);
  await network.provider.send("evm_mine", []);
}

async function main() {
  const deploymentFile = path.resolve(__dirname, "../deployments/localhost.json");
  if (!fs.existsSync(deploymentFile)) {
    throw new Error("deployments/localhost.json not found — run `npm run deploy:local` first");
  }
  const { contracts } = JSON.parse(fs.readFileSync(deploymentFile, "utf8"));

  const signers = await ethers.getSigners();
  // signers[1] is the relayer wallet the deploy script granted RELAYER_ROLE.
  const [owner, , kin1, kin2] = signers;

  const registry = await ethers.getContractAt("BequestRegistry", contracts.BequestRegistry);
  const vault = await ethers.getContractAt("BequestVault", contracts.BequestVault);
  const token = await ethers.getContractAt("MockERC20", contracts.MockERC20);

  log("Backend health");
  const health = await get("/health");
  assert.equal(health.ok, true, "backend not healthy");
  assert.equal(health.mockMode, true, "expected MOCK_MODE=true so codes come back inline");
  assert.equal(
    health.registryAddress.toLowerCase(),
    contracts.BequestRegistry.toLowerCase(),
    "backend REGISTRY_ADDRESS does not match the local deployment",
  );
  console.log(`     relayer ${health.relayerAddress}, mockMode ${health.mockMode}`);

  const hasRole = await registry.hasRole(await registry.RELAYER_ROLE(), health.relayerAddress);
  assert.equal(hasRole, true, "backend relayer lacks RELAYER_ROLE on-chain");
  console.log("     relayer holds RELAYER_ROLE ✓");

  // ---------------------------------------------------------------- contact
  log("Bind contact details off-chain with an owner signature");
  const phone = "+15550001111";
  const email = "owner@example.com";
  const { message } = await get(
    `/api/owners/contact-message?address=${owner.address}&phone=${encodeURIComponent(phone)}&email=${encodeURIComponent(email)}`,
  );
  const signature = await owner.signMessage(message);
  const contact = await post("/api/owners/contact", { address: owner.address, phone, email, signature });
  assert.match(contact.contactHash, /^0x[0-9a-f]{64}$/i, "no contact hash returned");
  assert.equal(contact.singleChannelFallback, false, "two channels should not be a fallback");
  console.log(`     contactHash ${contact.contactHash}`);

  log("Reject a contact registration signed by somebody else");
  const forged = await kin1.signMessage(message);
  await assert.rejects(
    () => post("/api/owners/contact", { address: owner.address, phone, email, signature: forged }),
    /401/,
    "backend accepted a signature from the wrong address",
  );
  console.log("     hijack attempt rejected ✓");

  // --------------------------------------------------------------- register
  log("Register the plan (60/40 between two kin)");
  if ((await registry.previewState(owner.address)) !== State.None) {
    throw new Error("this owner already has a plan — restart `hardhat node` and redeploy");
  }
  await (
    await registry.register(INTERVAL, LOCK, [kin1.address, kin2.address], [6000, 4000], contact.contactHash)
  ).wait();
  assert.equal(await registry.previewState(owner.address), State.Active);
  console.log(`     interval ${INTERVAL}s, lock ${LOCK}s, state Active`);

  // ---------------------------------------------------------------- deposit
  log("Escrow 10 native + 500 tUSD");
  const NATIVE_AMOUNT = ethers.parseEther("10");
  const TOKEN_AMOUNT = ethers.parseUnits("500", 18);
  await (await vault.depositNative({ value: NATIVE_AMOUNT })).wait();
  await (await token.approve(await vault.getAddress(), TOKEN_AMOUNT)).wait();
  await (await vault.depositERC20(await token.getAddress(), TOKEN_AMOUNT)).wait();
  assert.equal(await vault.balanceOf(owner.address, NATIVE), NATIVE_AMOUNT);
  assert.equal(await vault.balanceOf(owner.address, await token.getAddress()), TOKEN_AMOUNT);
  console.log("     balances match ✓");

  // --------------------------------------------------- 2FA through backend
  log("Two-factor proof of life via the backend (split code)");
  const challenge = await post("/api/verify/initiate", { owner: owner.address, reason: "manual" });
  assert.ok(challenge.mock, "MOCK_MODE should echo the code back");
  const { phone: phonePart, email: emailPart } = challenge.mock.parts;
  assert.equal(phonePart.length, 3, "phone should carry 3 of the 6 digits");
  assert.equal(emailPart.length, 3, "email should carry the other 3");
  assert.equal(`${phonePart}${emailPart}`, challenge.mock.fullCode, "halves must reassemble the code");
  console.log(`     code ${challenge.mock.fullCode} = phone ${phonePart} + email ${emailPart}`);

  log("Reject a wrong code");
  await assert.rejects(
    () => post("/api/verify/submit", { challengeId: challenge.challengeId, phonePart: "000", emailPart: "000" }),
    /40[01]/,
    "backend accepted a wrong code",
  );
  console.log("     wrong code rejected ✓");

  const beforeCheckIn = (await registry.planOf(owner.address)).lastCheckIn;
  await fastForward(5);
  const submitted = await post("/api/verify/submit", {
    challengeId: challenge.challengeId,
    phonePart,
    emailPart,
  });
  assert.match(submitted.txHash, /^0x[0-9a-f]{64}$/i, "no relayer tx hash returned");
  const afterCheckIn = (await registry.planOf(owner.address)).lastCheckIn;
  assert.ok(afterCheckIn > beforeCheckIn, "relayerCheckIn did not move lastCheckIn");
  console.log(`     relayed on-chain, lastCheckIn ${beforeCheckIn} -> ${afterCheckIn}`);

  log("Reuse of a consumed code is refused");
  await assert.rejects(
    () => post("/api/verify/submit", { challengeId: challenge.challengeId, phonePart, emailPart }),
    /40[0-9]/,
    "a consumed challenge was accepted twice",
  );
  console.log("     replay rejected ✓");

  // ------------------------------------------------------------ miss + freeze
  log("Miss the deadline — expect Locked and a frozen vault");
  await fastForward(Number(INTERVAL) + 10);
  assert.equal(await registry.previewState(owner.address), State.Locked);
  await assert.rejects(
    () => vault.withdraw(NATIVE, ethers.parseEther("1")),
    /AssetsFrozen/,
    "withdrawal succeeded while Locked",
  );
  assert.equal(await registry.isDistributable(owner.address), false, "Locked must not be claimable");
  await assert.rejects(
    () => vault.connect(kin1).claim(owner.address, NATIVE),
    /NotDistributable/,
    "kin claimed during the lock period",
  );
  console.log("     withdraw and claim both blocked ✓");

  // ---------------------------------------------------------------- recover
  log("Verify during the lock period — expect a full recovery to Active");
  const escalation = await post("/api/verify/initiate", { owner: owner.address, reason: "escalation" });
  await post("/api/verify/submit", {
    challengeId: escalation.challengeId,
    phonePart: escalation.mock.parts.phone,
    emailPart: escalation.mock.parts.email,
  });
  assert.equal(await registry.previewState(owner.address), State.Active);
  await (await vault.withdraw(NATIVE, ethers.parseEther("1"))).wait();
  assert.equal(await vault.balanceOf(owner.address, NATIVE), ethers.parseEther("9"));
  console.log("     back to Active, withdrawal unfrozen, 9 native left escrowed ✓");

  // ------------------------------------------------------------- escalate
  log("Go silent — expect Locked, then Distributable");
  await fastForward(Number(INTERVAL) + 10);
  assert.equal(await registry.previewState(owner.address), State.Locked);
  await fastForward(Number(LOCK) + 10);
  assert.equal(await registry.previewState(owner.address), State.Distributable);

  // A permissionless poke should materialise the state and emit for indexers.
  const pokeReceipt = await (await registry.connect(kin2).poke(owner.address)).wait();
  const emitted = (pokeReceipt?.logs ?? [])
    .map((l) => {
      try {
        return registry.interface.parseLog(l)?.name;
      } catch {
        return undefined;
      }
    })
    .filter(Boolean);
  assert.ok(emitted.includes("BecameDistributable"), `poke did not emit BecameDistributable (got ${emitted})`);
  assert.equal((await registry.planOf(owner.address)).state, State.Distributable);
  console.log(`     poke emitted ${emitted.join(", ")} ✓`);

  log("Owner can no longer withdraw or check in out of Distributable");
  await assert.rejects(() => vault.withdraw(NATIVE, 1n), /AssetsFrozen/);
  await assert.rejects(() => registry.checkIn(), /NotRecoverable|PlanNotActive|InvalidState|revert/);
  console.log("     distribution is final ✓");

  // ------------------------------------------------------------------ claim
  log("Kin claim independently — and the snapshot protects the second claimer");
  const escrowedNative = await vault.balanceOf(owner.address, NATIVE); // 9
  assert.equal(await vault.claimableOf(owner.address, NATIVE, kin1.address), (escrowedNative * 6000n) / 10000n);
  assert.equal(await vault.claimableOf(owner.address, NATIVE, kin2.address), (escrowedNative * 4000n) / 10000n);

  const kin1Before = await ethers.provider.getBalance(kin1.address);
  const claim1 = await (await vault.connect(kin1).claim(owner.address, NATIVE)).wait();
  const gas1 = claim1!.gasUsed * claim1!.gasPrice;
  const kin1After = await ethers.provider.getBalance(kin1.address);
  assert.equal(kin1After - kin1Before + gas1, ethers.parseEther("5.4"), "kin1 did not receive exactly 60%");

  // The live balance is now 3.6, but kin2 must still be owed 40% of the
  // original 9 — this is the bug the snapshot exists to prevent.
  assert.equal(await vault.balanceOf(owner.address, NATIVE), ethers.parseEther("3.6"));
  assert.equal(
    await vault.claimableOf(owner.address, NATIVE, kin2.address),
    ethers.parseEther("3.6"),
    "SNAPSHOT REGRESSION: kin2's share was computed off the shrunken balance",
  );
  console.log("     kin1 took 5.4 (60%), kin2 still owed 3.6 (40% of the original 9) ✓");

  log("Second kin sweeps everything in one transaction");
  await (await vault.connect(kin2).claimAll(owner.address)).wait();
  assert.equal(await vault.balanceOf(owner.address, NATIVE), 0n);
  assert.equal(await token.balanceOf(kin2.address), ethers.parseUnits("200", 18), "kin2 token share wrong");

  await (await vault.connect(kin1).claim(owner.address, await token.getAddress())).wait();
  assert.equal(await token.balanceOf(kin1.address), ethers.parseUnits("300", 18), "kin1 token share wrong");
  assert.equal(await vault.balanceOf(owner.address, await token.getAddress()), 0n);
  console.log("     500 tUSD split 300/200, vault fully drained ✓");

  log("Double claims and non-kin claims are refused");
  await assert.rejects(() => vault.connect(kin1).claim(owner.address, NATIVE), /AlreadyClaimed/);
  await assert.rejects(() => vault.connect(signers[5]).claim(owner.address, NATIVE), /NotKin/);
  console.log("     both refused ✓");

  console.log(
    `\n─────────────────────────────────────────\nEND-TO-END PASS — final state ${
      names[Number(await registry.previewState(owner.address))]
    }\n─────────────────────────────────────────\n`,
  );
}

main().catch((err) => {
  console.error("\nEND-TO-END FAILED\n", err);
  process.exitCode = 1;
});
