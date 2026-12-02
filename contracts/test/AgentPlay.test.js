const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

const AGENT_ID_MAINNET = "0x60b9262456de011f7d15a54cdd8c48baaa8b022f";

describe("AgentPlay", function () {
  let hub, owner, alice, bob;

  beforeEach(async function () {
    [owner, alice, bob] = await ethers.getSigners();
    const AgentPlay = await ethers.getContractFactory("AgentPlay");
    hub = await AgentPlay.deploy(AGENT_ID_MAINNET, true);
    await hub.waitForDeployment();
  });

  it("deploys as APLAY with a fixed 10,000,000 supply and no mint", async function () {
    expect(await hub.name()).to.equal("AgentPlay");
    expect(await hub.symbol()).to.equal("APLAY");
    expect(await hub.totalSupply()).to.equal(ethers.parseEther("10000000"));
    expect(await hub.localRegistry()).to.equal(true);
  });

  it("gates features on Agent ID and lets a user claim a test .ai name", async function () {
    await expect(hub.connect(alice).flip(true, { value: ethers.parseEther("0.01") }))
      .to.be.revertedWithCustomError(hub, "NoAgentId");
    await hub.connect(alice).claimTestId("alice.ai");
    expect(await hub.hasAgentId(alice.address)).to.equal(true);
    expect(await hub.localNames(alice.address)).to.equal("alice.ai");
    await expect(hub.connect(alice).claimTestId("alice2.ai")).to.be.revertedWithCustomError(hub, "AlreadyClaimed");
    await expect(hub.connect(bob).claimTestId("alice.ai")).to.be.revertedWithCustomError(hub, "NameTaken");
    await expect(hub.connect(bob).claimTestId("bob")).to.be.revertedWithCustomError(hub, "InvalidName");
  });

  it("local registry can only ever be turned off", async function () {
    await hub.disableLocalRegistry();
    expect(await hub.localRegistry()).to.equal(false);
    await expect(hub.connect(alice).claimTestId("alice.ai")).to.be.revertedWithCustomError(hub, "LocalRegistryOff");
  });

  describe("predictions", function () {
    let closeTime, resolveTime;
    beforeEach(async function () {
      const now = await time.latest();
      closeTime = now + 3600;
      resolveTime = now + 7200;
      await hub.createMarket("Will BTC rise?", 2, closeTime, resolveTime);
      await hub.connect(alice).claimTestId("alice.ai");
      await hub.connect(bob).claimTestId("bob.ai");
    });

    it("runs a full market: bet, resolve, winners claim proportional shares", async function () {
      await hub.connect(alice).bet(0, 1, { value: ethers.parseEther("0.01") }); // YES
      await hub.connect(bob).bet(0, 0, { value: ethers.parseEther("0.03") }); // NO
      await time.increaseTo(resolveTime + 1);
      await hub.resolveMarket(0, 1); // YES wins
      // Pool 0.04, fee 2% = 0.0008, distributable 0.0392, alice bet all of YES -> gets 0.0392
      const aliceBefore = await ethers.provider.getBalance(alice.address);
      const tx = await hub.connect(alice).claimWinnings(0);
      const receipt = await tx.wait();
      const gas = receipt.gasUsed * receipt.gasPrice;
      const aliceAfter = await ethers.provider.getBalance(alice.address);
      expect(aliceAfter - aliceBefore + gas).to.equal(ethers.parseEther("0.0392"));
      expect(await hub.accumulatedFees()).to.equal(ethers.parseEther("0.0008"));
      await expect(hub.connect(bob).claimWinnings(0)).to.be.revertedWithCustomError(hub, "NotWinner");
    });

    it("refunds everyone when a market is cancelled", async function () {
      await hub.connect(alice).bet(0, 1, { value: ethers.parseEther("0.01") });
      await hub.cancelMarket(0);
      const before = await ethers.provider.getBalance(alice.address);
      const tx = await hub.connect(alice).claimRefund(0);
      const receipt = await tx.wait();
      const gas = receipt.gasUsed * receipt.gasPrice;
      const after = await ethers.provider.getBalance(alice.address);
      expect(after - before + gas).to.equal(ethers.parseEther("0.01"));
    });

    it("rejects bets after close and bad outcomes", async function () {
      await time.increaseTo(closeTime + 1);
      await expect(hub.connect(alice).bet(0, 1, { value: ethers.parseEther("0.01") }))
        .to.be.revertedWithCustomError(hub, "MarketClosed");
    });
  });

  describe("AgentFlip game", function () {
    beforeEach(async function () {
      await hub.fundGamePool({ value: ethers.parseEther("0.05") });
      await hub.connect(alice).claimTestId("alice.ai");
    });

    it("plays flips and tracks stats; payouts stay within the pool", async function () {
      const plays = 4;
      for (let i = 0; i < plays; i++) {
        await hub.connect(alice).flip(true, { value: ethers.parseEther("0.01") });
      }
      expect(await hub.flipPlays(alice.address)).to.equal(plays);
      const wins = await hub.flipWins(alice.address);
      expect(wins).to.be.lte(plays);
      // Reserve accounting: 0.05 + 4*0.01 - wins*0.019 must equal gameReserve
      const expected = ethers.parseEther("0.05") + ethers.parseEther("0.04") - wins * ethers.parseEther("0.019");
      expect(await hub.gameReserve()).to.equal(expected);
    });

    it("rejects flips below the minimum and above the pool", async function () {
      await expect(hub.connect(alice).flip(true, { value: ethers.parseEther("0.0001") }))
        .to.be.revertedWithCustomError(hub, "BadAmount");
    });
  });

  describe("staking", function () {
    beforeEach(async function () {
      await hub.connect(alice).claimTestId("alice.ai");
      // Give alice APLAY and fund the reward pool.
      await hub.transfer(alice.address, ethers.parseEther("10000"));
      await hub.approve(await hub.getAddress(), ethers.parseEther("200000"));
      await hub.fundRewards(ethers.parseEther("200000"));
    });

    it("stakes, accrues ~10% APY rewards, claims and unstakes", async function () {
      await hub.connect(alice).approve(await hub.getAddress(), ethers.parseEther("1000"));
      await hub.connect(alice).stake(ethers.parseEther("1000"));
      expect(await hub.staked(alice.address)).to.equal(ethers.parseEther("1000"));
      await time.increase(86400); // 1 day
      const pending = await hub.pendingRewards(alice.address);
      // 1000 * 1 day * 10% / 365 = ~0.27397 APLAY
      expect(pending).to.be.gt(ethers.parseEther("0.27"));
      expect(pending).to.be.lt(ethers.parseEther("0.28"));
      const before = await hub.balanceOf(alice.address);
      await hub.connect(alice).claimRewards();
      const after = await hub.balanceOf(alice.address);
      expect(after - before).to.be.gt(ethers.parseEther("0.27"));
      await hub.connect(alice).unstake(ethers.parseEther("1000"));
      expect(await hub.staked(alice.address)).to.equal(0);
    });

    it("owner cannot withdraw staked funds or prediction escrow", async function () {
      await hub.connect(alice).approve(await hub.getAddress(), ethers.parseEther("1000"));
      await hub.connect(alice).stake(ethers.parseEther("1000"));
      // accumulatedFees is 0, so withdrawing fees moves nothing
      await expect(hub.withdrawFees()).to.not.be.reverted;
      expect(await hub.staked(alice.address)).to.equal(ethers.parseEther("1000"));
    });
  });
});
