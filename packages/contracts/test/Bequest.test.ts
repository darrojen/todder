import { expect } from "chai";
import { ethers } from "hardhat";
import { time, loadFixture } from "@nomicfoundation/hardhat-network-helpers";

const DAY = 24 * 60 * 60;
const INTERVAL = 30 * DAY; // required proof-of-life cadence
const LOCK = 7 * DAY; // grace window after a miss

// State enum mirror
const State = { None: 0n, Active: 1n, Locked: 2n, Distributable: 3n };
const NATIVE = ethers.ZeroAddress;

describe("Bequest protocol", () => {
  async function deployFixture() {
    const [admin, owner, kin1, kin2, kin3, stranger, relayer] = await ethers.getSigners();

    const registry = await ethers.deployContract("BequestRegistry", [admin.address]);
    const vault = await ethers.deployContract("BequestVault", [await registry.getAddress()]);
    const token = await ethers.deployContract("MockERC20", ["Demo", "DEMO", 18]);

    await registry.connect(admin).grantRole(await registry.RELAYER_ROLE(), relayer.address);
    await token.mint(owner.address, ethers.parseEther("1000"));

    const contactHash = ethers.keccak256(ethers.toUtf8Bytes("+15550001111|owner@example.com|salt"));

    /** Register `owner` with the given kin/share pairs. */
    async function register(pairs: Array<[string, number]>, interval = INTERVAL, lock = LOCK) {
      return registry
        .connect(owner)
        .register(interval, lock, pairs.map((p) => p[0]), pairs.map((p) => p[1]), contactHash);
    }

    return { registry, vault, token, admin, owner, kin1, kin2, kin3, stranger, relayer, register, contactHash };
  }

  /** Registered 60/40 with 100 native + 500 DEMO escrowed. */
  async function fundedFixture() {
    const base = await deployFixture();
    const { registry, vault, token, owner, kin1, kin2, register } = base;

    await register([
      [kin1.address, 6_000],
      [kin2.address, 4_000],
    ]);
    await vault.connect(owner).depositNative({ value: ethers.parseEther("100") });
    await token.connect(owner).approve(await vault.getAddress(), ethers.parseEther("500"));
    await vault.connect(owner).depositERC20(await token.getAddress(), ethers.parseEther("500"));

    void registry;
    return base;
  }

  // ------------------------------------------------------------------ registration

  describe("registration", () => {
    it("registers an owner as Active with N beneficiaries", async () => {
      const { registry, owner, kin1, kin2, register, contactHash } = await loadFixture(deployFixture);

      await expect(register([
        [kin1.address, 6_000],
        [kin2.address, 4_000],
      ]))
        .to.emit(registry, "Registered")
        .withArgs(owner.address, INTERVAL, LOCK, 2, contactHash);

      expect(await registry.previewState(owner.address)).to.equal(State.Active);
      expect(await registry.sharesOf(owner.address, kin1.address)).to.equal(6_000);
      expect(await registry.sharesOf(owner.address, kin2.address)).to.equal(4_000);
      expect(await registry.kinCountOf(owner.address)).to.equal(2);
    });

    it("supports many beneficiaries (not a fixed number)", async () => {
      const { registry, owner, register } = await loadFixture(deployFixture);
      const signers = await ethers.getSigners();
      // 10 beneficiaries at 1000 bps each == 100%.
      const pairs = signers.slice(5, 15).map((s) => [s.address, 1_000] as [string, number]);

      await register(pairs);
      expect(await registry.kinCountOf(owner.address)).to.equal(10);
    });

    it("rejects shares that do not sum to 100%", async () => {
      const { registry, kin1, kin2, register } = await loadFixture(deployFixture);
      await expect(register([
        [kin1.address, 6_000],
        [kin2.address, 3_999],
      ])).to.be.revertedWithCustomError(registry, "SharesMustSumTo100");
    });

    it("rejects duplicate, zero-address, self, and zero-share beneficiaries", async () => {
      const { registry, owner, kin1, register } = await loadFixture(deployFixture);

      await expect(register([
        [kin1.address, 5_000],
        [kin1.address, 5_000],
      ])).to.be.revertedWithCustomError(registry, "DuplicateKin");

      await expect(register([
        [ethers.ZeroAddress, 10_000],
      ])).to.be.revertedWithCustomError(registry, "ZeroKinAddress");

      await expect(register([
        [owner.address, 10_000],
      ])).to.be.revertedWithCustomError(registry, "OwnerCannotBeKin");

      await expect(register([
        [kin1.address, 10_000],
        [(await ethers.getSigners())[8].address, 0],
      ])).to.be.revertedWithCustomError(registry, "ZeroShare");
    });

    it("rejects empty kin, mismatched arrays, double registration, bad schedules", async () => {
      const { registry, kin1, kin2, register } = await loadFixture(deployFixture);

      await expect(register([])).to.be.revertedWithCustomError(registry, "NoKin");

      await expect(
        registry.connect((await ethers.getSigners())[1]).register(
          INTERVAL,
          LOCK,
          [kin1.address, kin2.address],
          [10_000],
          ethers.ZeroHash,
        ),
      ).to.be.revertedWithCustomError(registry, "LengthMismatch");

      await register([[kin1.address, 10_000]]);
      await expect(register([[kin1.address, 10_000]])).to.be.revertedWithCustomError(
        registry,
        "AlreadyRegistered",
      );
    });

    it("enforces schedule bounds", async () => {
      const { registry, kin1, register } = await loadFixture(deployFixture);
      await expect(register([[kin1.address, 10_000]], 1, LOCK)).to.be.revertedWithCustomError(
        registry,
        "IntervalOutOfRange",
      );
      await expect(register([[kin1.address, 10_000]], INTERVAL, 1)).to.be.revertedWithCustomError(
        registry,
        "LockPeriodOutOfRange",
      );
    });
  });

  // ---------------------------------------------------------------- state machine

  describe("state machine", () => {
    it("stays Active until the interval elapses, then reads Locked without any poke", async () => {
      const { registry, owner, kin1, register } = await loadFixture(deployFixture);
      await register([[kin1.address, 10_000]]);

      await time.increase(INTERVAL - 60);
      expect(await registry.previewState(owner.address)).to.equal(State.Active);

      await time.increase(120);
      // Derived, so correct even though nobody has paid gas to advance it.
      expect(await registry.previewState(owner.address)).to.equal(State.Locked);
      expect((await registry.planOf(owner.address)).state).to.equal(State.Active); // not yet materialized
    });

    it("poke() materializes Active -> Locked and emits", async () => {
      const { registry, owner, kin1, register } = await loadFixture(deployFixture);
      await register([[kin1.address, 10_000]]);
      const lastCheckIn = (await registry.planOf(owner.address)).lastCheckIn;

      await time.increase(INTERVAL + 1);
      await expect(registry.poke(owner.address))
        .to.emit(registry, "Locked")
        .withArgs(owner.address, lastCheckIn + BigInt(INTERVAL), lastCheckIn + BigInt(INTERVAL) + BigInt(LOCK));

      expect((await registry.planOf(owner.address)).state).to.equal(State.Locked);
    });

    it("owner check-in during Locked returns the plan to Active", async () => {
      const { registry, owner, kin1, register } = await loadFixture(deployFixture);
      await register([[kin1.address, 10_000]]);

      await time.increase(INTERVAL + 1);
      await registry.poke(owner.address);
      expect(await registry.previewState(owner.address)).to.equal(State.Locked);

      await expect(registry.connect(owner).checkIn()).to.emit(registry, "Reactivated");
      expect(await registry.previewState(owner.address)).to.equal(State.Active);
      expect((await registry.planOf(owner.address)).lockedAt).to.equal(0);
    });

    it("escalates Locked -> Distributable when the lock period expires", async () => {
      const { registry, owner, kin1, register } = await loadFixture(deployFixture);
      await register([[kin1.address, 10_000]]);

      await time.increase(INTERVAL + 1);
      await registry.poke(owner.address);
      await time.increase(LOCK);

      expect(await registry.previewState(owner.address)).to.equal(State.Distributable);
      await expect(registry.poke(owner.address)).to.emit(registry, "BecameDistributable");
      expect(await registry.isDistributable(owner.address)).to.equal(true);
    });

    it("goes straight to Distributable if nobody poked during the lock window", async () => {
      const { registry, owner, kin1, register } = await loadFixture(deployFixture);
      await register([[kin1.address, 10_000]]);

      // Skipping the intermediate poke must not grant extra grace: the lock clock
      // starts at the missed deadline, not at the time of the poke.
      await time.increase(INTERVAL + LOCK + 1);
      expect(await registry.previewState(owner.address)).to.equal(State.Distributable);
      await expect(registry.poke(owner.address)).to.emit(registry, "BecameDistributable");
    });

    it("Distributable is terminal — check-in reverts", async () => {
      const { registry, owner, kin1, relayer, register } = await loadFixture(deployFixture);
      await register([[kin1.address, 10_000]]);
      await time.increase(INTERVAL + LOCK + 1);

      await expect(registry.connect(owner).checkIn()).to.be.revertedWithCustomError(
        registry,
        "AlreadyDistributable",
      );
      await expect(registry.connect(relayer).relayerCheckIn(owner.address)).to.be.revertedWithCustomError(
        registry,
        "AlreadyDistributable",
      );
    });

    it("relayerCheckIn is restricted to RELAYER_ROLE", async () => {
      const { registry, owner, kin1, stranger, relayer, register } = await loadFixture(deployFixture);
      await register([[kin1.address, 10_000]]);
      await time.increase(INTERVAL + 1);

      await expect(registry.connect(stranger).relayerCheckIn(owner.address))
        .to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount");

      await expect(registry.connect(relayer).relayerCheckIn(owner.address)).to.emit(registry, "CheckedIn");
      expect(await registry.previewState(owner.address)).to.equal(State.Active);
    });

    it("reports countdown deadlines for the dashboard", async () => {
      const { registry, owner, kin1, register } = await loadFixture(deployFixture);
      await register([[kin1.address, 10_000]]);
      const lastCheckIn = (await registry.planOf(owner.address)).lastCheckIn;

      let [checkInDeadline, distributableAt] = await registry.deadlinesOf(owner.address);
      expect(checkInDeadline).to.equal(lastCheckIn + BigInt(INTERVAL));
      expect(distributableAt).to.equal(0);

      await time.increase(INTERVAL + 1);
      [checkInDeadline, distributableAt] = await registry.deadlinesOf(owner.address);
      expect(checkInDeadline).to.equal(0);
      expect(distributableAt).to.equal(lastCheckIn + BigInt(INTERVAL) + BigInt(LOCK));
    });

    it("blocks kin/schedule edits once the plan is no longer Active", async () => {
      const { registry, owner, kin1, kin2, register } = await loadFixture(deployFixture);
      await register([[kin1.address, 10_000]]);
      await time.increase(INTERVAL + 1);

      await expect(
        registry.connect(owner).updateKin([kin2.address], [10_000]),
      ).to.be.revertedWithCustomError(registry, "PlanNotActive");
      await expect(
        registry.connect(owner).updateSchedule(INTERVAL, LOCK),
      ).to.be.revertedWithCustomError(registry, "PlanNotActive");
    });

    it("clears stale shares when kin are replaced", async () => {
      const { registry, owner, kin1, kin2, kin3, register } = await loadFixture(deployFixture);
      await register([
        [kin1.address, 6_000],
        [kin2.address, 4_000],
      ]);

      await registry.connect(owner).updateKin([kin3.address], [10_000]);
      expect(await registry.sharesOf(owner.address, kin1.address)).to.equal(0);
      expect(await registry.sharesOf(owner.address, kin2.address)).to.equal(0);
      expect(await registry.sharesOf(owner.address, kin3.address)).to.equal(10_000);
      expect(await registry.kinCountOf(owner.address)).to.equal(1);
    });
  });

  // --------------------------------------------------------------- vault: escrow

  describe("vault deposits and withdrawals", () => {
    it("escrows native and ERC-20, and enumerates assets", async () => {
      const { vault, token, owner } = await loadFixture(fundedFixture);

      expect(await vault.balanceOf(owner.address, NATIVE)).to.equal(ethers.parseEther("100"));
      expect(await vault.balanceOf(owner.address, await token.getAddress())).to.equal(
        ethers.parseEther("500"),
      );
      expect(await vault.assetsOf(owner.address)).to.deep.equal([NATIVE, await token.getAddress()]);
    });

    it("lets the owner withdraw while Active", async () => {
      const { vault, owner } = await loadFixture(fundedFixture);

      await expect(
        vault.connect(owner).withdraw(NATIVE, ethers.parseEther("40")),
      ).to.changeEtherBalance(owner, ethers.parseEther("40"));
      expect(await vault.balanceOf(owner.address, NATIVE)).to.equal(ethers.parseEther("60"));
    });

    it("FREEZES withdrawals the moment the plan locks", async () => {
      const { vault, owner } = await loadFixture(fundedFixture);
      await time.increase(INTERVAL + 1);

      await expect(
        vault.connect(owner).withdraw(NATIVE, ethers.parseEther("1")),
      ).to.be.revertedWithCustomError(vault, "AssetsFrozen");
    });

    it("unfreezes withdrawals after a successful recovery check-in", async () => {
      const { registry, vault, owner } = await loadFixture(fundedFixture);
      await time.increase(INTERVAL + 1);
      await registry.connect(owner).checkIn();

      await expect(
        vault.connect(owner).withdraw(NATIVE, ethers.parseEther("10")),
      ).to.changeEtherBalance(owner, ethers.parseEther("10"));
    });

    it("rejects deposits once Distributable, and from unregistered owners", async () => {
      const { vault, owner, stranger } = await loadFixture(fundedFixture);

      await expect(
        vault.connect(stranger).depositNative({ value: 1n }),
      ).to.be.revertedWithCustomError(vault, "NotRegistered");

      await time.increase(INTERVAL + LOCK + 1);
      await expect(
        vault.connect(owner).depositNative({ value: 1n }),
      ).to.be.revertedWithCustomError(vault, "PlanIsDistributable");
    });

    it("rejects over-withdrawal", async () => {
      const { vault, owner } = await loadFixture(fundedFixture);
      await expect(
        vault.connect(owner).withdraw(NATIVE, ethers.parseEther("101")),
      ).to.be.revertedWithCustomError(vault, "InsufficientBalance");
    });
  });

  // ---------------------------------------------------------------- vault: claims

  describe("kin claims", () => {
    it("pays each kin exactly their percentage of native and ERC-20", async () => {
      const { vault, token, owner, kin1, kin2 } = await loadFixture(fundedFixture);
      await time.increase(INTERVAL + LOCK + 1);

      await expect(vault.connect(kin1).claim(owner.address, NATIVE)).to.changeEtherBalance(
        kin1,
        ethers.parseEther("60"),
      );
      await expect(vault.connect(kin2).claim(owner.address, NATIVE)).to.changeEtherBalance(
        kin2,
        ethers.parseEther("40"),
      );

      await vault.connect(kin1).claim(owner.address, await token.getAddress());
      await vault.connect(kin2).claim(owner.address, await token.getAddress());
      expect(await token.balanceOf(kin1.address)).to.equal(ethers.parseEther("300"));
      expect(await token.balanceOf(kin2.address)).to.equal(ethers.parseEther("200"));
    });

    it("SNAPSHOT: an early claim does not shrink a later kin's share", async () => {
      const { vault, owner, kin1, kin2 } = await loadFixture(fundedFixture);
      await time.increase(INTERVAL + LOCK + 1);

      // kin1 takes 60, leaving a live balance of 40. Without snapshotting, kin2's
      // 40% would be computed against 40 and pay only 16 — the bug this guards.
      await vault.connect(kin1).claim(owner.address, NATIVE);
      expect(await vault.balanceOf(owner.address, NATIVE)).to.equal(ethers.parseEther("40"));
      expect(await vault.claimableOf(owner.address, NATIVE, kin2.address)).to.equal(
        ethers.parseEther("40"),
      );

      await expect(vault.connect(kin2).claim(owner.address, NATIVE)).to.changeEtherBalance(
        kin2,
        ethers.parseEther("40"),
      );
      expect(await vault.balanceOf(owner.address, NATIVE)).to.equal(0);
    });

    it("splits N ways with rounding dust left behind, never over-paying", async () => {
      const { registry, vault, owner, kin1, kin2, kin3 } = await loadFixture(deployFixture);
      await registry.connect(owner).register(
        INTERVAL,
        LOCK,
        [kin1.address, kin2.address, kin3.address],
        [3_333, 3_333, 3_334],
        ethers.ZeroHash,
      );

      // 100 wei / 3 is deliberately indivisible.
      await vault.connect(owner).depositNative({ value: 100n });
      await time.increase(INTERVAL + LOCK + 1);

      await expect(vault.connect(kin1).claim(owner.address, NATIVE)).to.changeEtherBalance(kin1, 33n);
      await expect(vault.connect(kin2).claim(owner.address, NATIVE)).to.changeEtherBalance(kin2, 33n);
      await expect(vault.connect(kin3).claim(owner.address, NATIVE)).to.changeEtherBalance(kin3, 33n);

      // 1 wei of dust remains escrowed — payouts never exceed the deposit.
      expect(await vault.balanceOf(owner.address, NATIVE)).to.equal(1n);
    });

    it("rejects non-kin, double claims, and claims before distribution", async () => {
      const { vault, owner, kin1, stranger } = await loadFixture(fundedFixture);

      await expect(vault.connect(kin1).claim(owner.address, NATIVE)).to.be.revertedWithCustomError(
        vault,
        "NotDistributable",
      );

      await time.increase(INTERVAL + LOCK + 1);

      await expect(vault.connect(stranger).claim(owner.address, NATIVE)).to.be.revertedWithCustomError(
        vault,
        "NotKin",
      );

      await vault.connect(kin1).claim(owner.address, NATIVE);
      await expect(vault.connect(kin1).claim(owner.address, NATIVE)).to.be.revertedWithCustomError(
        vault,
        "AlreadyClaimed",
      );
    });

    it("claimAll sweeps every escrowed asset in one transaction", async () => {
      const { vault, token, owner, kin1 } = await loadFixture(fundedFixture);
      await time.increase(INTERVAL + LOCK + 1);

      await vault.connect(kin1).claimAll(owner.address);

      expect(await token.balanceOf(kin1.address)).to.equal(ethers.parseEther("300"));
      expect(await vault.claimed(owner.address, NATIVE, kin1.address)).to.equal(true);
      expect(await vault.claimed(owner.address, await token.getAddress(), kin1.address)).to.equal(true);
    });

    // ------------------------------------------------------- gasless claim (claimFor)

    const CLAIM_TYPES = {
      Claim: [
        { name: "owner", type: "address" },
        { name: "asset", type: "address" },
        { name: "kin", type: "address" },
        { name: "deadline", type: "uint256" },
      ],
    };

    async function claimDomain(vault: { getAddress(): Promise<string> }) {
      const { chainId } = await ethers.provider.getNetwork();
      return {
        name: "BequestVault",
        version: "1",
        chainId,
        verifyingContract: await vault.getAddress(),
      };
    }

    it("claimFor: relayer submits a kin's signature — the kin is paid, the relayer spends the gas", async () => {
      const { vault, owner, kin1, relayer } = await loadFixture(fundedFixture);
      await time.increase(INTERVAL + LOCK + 1);

      const domain = await claimDomain(vault);
      const deadline = BigInt(await time.latest()) + BigInt(DAY);
      const value = { owner: owner.address, asset: NATIVE, kin: kin1.address, deadline };
      const signature = await kin1.signTypedData(domain, CLAIM_TYPES, value);

      // kin1's 60 lands with kin1; the relayer, not the beneficiary, moves the tx.
      await expect(
        vault.connect(relayer).claimFor(owner.address, NATIVE, kin1.address, deadline, signature),
      ).to.changeEtherBalances([kin1, relayer], [ethers.parseEther("60"), 0n]);
      expect(await vault.claimed(owner.address, NATIVE, kin1.address)).to.equal(true);

      // The claimed mapping spends the signature: a replay reverts.
      await expect(
        vault.connect(relayer).claimFor(owner.address, NATIVE, kin1.address, deadline, signature),
      ).to.be.revertedWithCustomError(vault, "AlreadyClaimed");
    });

    it("claimFor: an owner's own signature (claim) and a relayer's (claimFor) can't both spend the same share", async () => {
      const { vault, owner, kin1, relayer } = await loadFixture(fundedFixture);
      await time.increase(INTERVAL + LOCK + 1);

      // kin1 claims directly first…
      await vault.connect(kin1).claim(owner.address, NATIVE);

      // …so a later gasless claim for the same (owner, asset, kin) is already spent.
      const domain = await claimDomain(vault);
      const deadline = BigInt(await time.latest()) + BigInt(DAY);
      const signature = await kin1.signTypedData(domain, CLAIM_TYPES, {
        owner: owner.address,
        asset: NATIVE,
        kin: kin1.address,
        deadline,
      });
      await expect(
        vault.connect(relayer).claimFor(owner.address, NATIVE, kin1.address, deadline, signature),
      ).to.be.revertedWithCustomError(vault, "AlreadyClaimed");
    });

    it("claimFor: rejects an expired deadline, a forged signer, and a signer who isn't kin", async () => {
      const { vault, owner, kin1, stranger, relayer } = await loadFixture(fundedFixture);
      await time.increase(INTERVAL + LOCK + 1);
      const domain = await claimDomain(vault);

      // Expired deadline.
      const past = BigInt(await time.latest()) - 1n;
      const expiredSig = await kin1.signTypedData(domain, CLAIM_TYPES, {
        owner: owner.address,
        asset: NATIVE,
        kin: kin1.address,
        deadline: past,
      });
      await expect(
        vault.connect(relayer).claimFor(owner.address, NATIVE, kin1.address, past, expiredSig),
      ).to.be.revertedWithCustomError(vault, "SignatureExpired");

      const deadline = BigInt(await time.latest()) + BigInt(DAY);

      // A stranger signs but the call names kin1 as the beneficiary — recovered
      // signer != kin, so it's rejected before any payout logic runs.
      const forgedSig = await stranger.signTypedData(domain, CLAIM_TYPES, {
        owner: owner.address,
        asset: NATIVE,
        kin: kin1.address,
        deadline,
      });
      await expect(
        vault.connect(relayer).claimFor(owner.address, NATIVE, kin1.address, deadline, forgedSig),
      ).to.be.revertedWithCustomError(vault, "InvalidSignature");

      // A correctly-signed request from someone who simply isn't a beneficiary.
      const strangerSig = await stranger.signTypedData(domain, CLAIM_TYPES, {
        owner: owner.address,
        asset: NATIVE,
        kin: stranger.address,
        deadline,
      });
      await expect(
        vault
          .connect(relayer)
          .claimFor(owner.address, NATIVE, stranger.address, deadline, strangerSig),
      ).to.be.revertedWithCustomError(vault, "NotKin");
    });

    it("claimableOf reports 0 before distribution and after claiming", async () => {
      const { vault, owner, kin1 } = await loadFixture(fundedFixture);
      expect(await vault.claimableOf(owner.address, NATIVE, kin1.address)).to.equal(0);

      await time.increase(INTERVAL + LOCK + 1);
      expect(await vault.claimableOf(owner.address, NATIVE, kin1.address)).to.equal(
        ethers.parseEther("60"),
      );

      await vault.connect(kin1).claim(owner.address, NATIVE);
      expect(await vault.claimableOf(owner.address, NATIVE, kin1.address)).to.equal(0);
    });

    it("a reentrant kin still receives exactly one share", async () => {
      const { registry, vault, owner, kin2 } = await loadFixture(deployFixture);

      const attacker = await ethers.deployContract("ReentrantKin", [
        await vault.getAddress(),
        owner.address,
      ]);
      const attackerAddress = await attacker.getAddress();

      await registry.connect(owner).register(
        INTERVAL,
        LOCK,
        [attackerAddress, kin2.address],
        [5_000, 5_000],
        ethers.ZeroHash,
      );
      await vault.connect(owner).depositNative({ value: ethers.parseEther("100") });
      await time.increase(INTERVAL + LOCK + 1);

      await attacker.attack();

      expect(await attacker.reentryAttempts()).to.equal(1n);
      expect(await ethers.provider.getBalance(attackerAddress)).to.equal(ethers.parseEther("50"));
      // kin2's half is untouched and still claimable.
      expect(await vault.claimableOf(owner.address, NATIVE, kin2.address)).to.equal(
        ethers.parseEther("50"),
      );
    });
  });

  // ------------------------------------------------------------------ admin/pause

  describe("admin", () => {
    it("pause blocks registration and check-ins but never blocks claims", async () => {
      const { registry, vault, admin, owner, kin1, register } = await loadFixture(deployFixture);
      await register([[kin1.address, 10_000]]);
      await vault.connect(owner).depositNative({ value: ethers.parseEther("10") });

      await registry.connect(admin).pause();
      await expect(registry.connect(owner).checkIn()).to.be.revertedWithCustomError(
        registry,
        "EnforcedPause",
      );

      // Kin must remain able to claim even while the registry is paused —
      // pausing must not become a way to strand an inheritance.
      await time.increase(INTERVAL + LOCK + 1);
      await expect(vault.connect(kin1).claim(owner.address, NATIVE)).to.changeEtherBalance(
        kin1,
        ethers.parseEther("10"),
      );
    });

    it("only admin can pause", async () => {
      const { registry, stranger } = await loadFixture(deployFixture);
      await expect(registry.connect(stranger).pause()).to.be.revertedWithCustomError(
        registry,
        "AccessControlUnauthorizedAccount",
      );
    });
  });
});
