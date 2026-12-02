const { ethers } = require("hardhat");
const fs = require("fs");

// Official SPACE ID Agent ID contract on BNB Chain mainnet (from the Binance announcement).
const AGENT_ID_MAINNET = "0x60b9262456de011f7d15a54cdd8c48baaa8b022f";
// PancakeSwap V2 router on BSC testnet.
const PCS_ROUTER_TESTNET = "0xD99D1c33F9fC3444f8101754aBC46c52416550D1";

async function main() {
  const [deployer] = await ethers.getSigners();
  const net = await ethers.provider.getNetwork();
  console.log("Network:", net.name, "chainId:", net.chainId.toString());
  console.log("Deployer:", deployer.address);
  console.log("Deployer balance:", ethers.formatEther(await ethers.provider.getBalance(deployer.address)), "BNB");

  // 1. Deploy AgentPlay (single consolidated contract), local registry ON for testnet.
  const AgentPlay = await ethers.getContractFactory("AgentPlay");
  const hub = await AgentPlay.deploy(AGENT_ID_MAINNET, true);
  await hub.waitForDeployment();
  const hubAddr = await hub.getAddress();
  const receipt = await hub.deploymentTransaction().wait();
  console.log("\nAgentPlay deployed at:", hubAddr);
  console.log("Deploy gas used:", receipt.gasUsed.toString());

  // 2. Deployer claims a test Agent ID so it can demo every feature.
  const txClaim = await hub.claimTestId("agentplay.ai");
  await txClaim.wait();
  console.log("Test Agent ID claimed: agentplay.ai");

  // 3. Fund the flip game pool with 0.02 tBNB.
  const txFund = await hub.fundGamePool({ value: ethers.parseEther("0.02") });
  await txFund.wait();
  console.log("Game pool funded: 0.02 tBNB");

  // 4. Fund the staking reward pool with 200,000 APLAY.
  const rewardAmount = ethers.parseEther("200000");
  const txApprove = await hub.approve(hubAddr, rewardAmount);
  await txApprove.wait();
  const txRewards = await hub.fundRewards(rewardAmount);
  await txRewards.wait();
  console.log("Staking reward pool funded: 200,000 APLAY");

  // 5. Seed two prediction markets.
  const now = Math.floor(Date.now() / 1000);
  const m1 = await hub.createMarket(
    "Will BTC close above $95,000 on 10 Dec 2026?",
    2,
    now + 6 * 86400, // closes 8 Dec 2026
    now + 7 * 86400 // resolves 9 Dec 2026
  );
  await m1.wait();
  const m2 = await hub.createMarket(
    "Arsenal vs Real Madrid — who wins? (UCL, 9 Dec 2026)",
    3,
    now + 6 * 86400 + 3600 * 20, // closes 9 Dec ~20:00 UTC
    now + 7 * 86400 // resolves 10 Dec 2026
  );
  await m2.wait();
  console.log("Markets created: 0 = BTC above $95k (YES/NO), 1 = Arsenal/Real Madrid (Home/Draw/Away)");

  // 6. Add APLAY/tBNB liquidity on PancakeSwap testnet so the swap section works.
  // Verify the router is what we expect before touching it.
  const routerAbi = [
    "function factory() external view returns (address)",
    "function WETH() external view returns (address)",
    "function addLiquidityETH(address token, uint256 amountTokenDesired, uint256 amountTokenMin, uint256 amountETHMin, address to, uint256 deadline) external payable returns (uint256 amountToken, uint256 amountETH, uint256 liquidity)",
  ];
  const router = new ethers.Contract(PCS_ROUTER_TESTNET, routerAbi, deployer);
  const factory = await router.factory();
  const weth = await router.WETH();
  console.log("PancakeSwap testnet router factory:", factory, "WETH:", weth);
  const liqToken = ethers.parseEther("300000");
  const liqBnb = ethers.parseEther("0.03");
  const txLiqApprove = await hub.approve(PCS_ROUTER_TESTNET, liqToken);
  await txLiqApprove.wait();
  const deadline = Math.floor(Date.now() / 1000) + 600;
  const txLiq = await router.addLiquidityETH(hubAddr, liqToken, 0, 0, deployer.address, deadline, {
    value: liqBnb,
  });
  const liqReceipt = await txLiq.wait();
  console.log("Liquidity added: 300,000 APLAY + 0.03 tBNB (gas:", liqReceipt.gasUsed.toString() + ")");

  const deployment = {
    network: net.name,
    chainId: Number(net.chainId),
    contract: "AgentPlay",
    address: hubAddr,
    deployTx: receipt.hash,
    deployGasUsed: receipt.gasUsed.toString(),
    agentIdContractMainnet: AGENT_ID_MAINNET,
    localRegistry: true,
    pancakeSwapRouterTestnet: PCS_ROUTER_TESTNET,
    pancakeSwapFactoryTestnet: factory,
    deployer: deployer.address,
    seeded: {
      gamePoolTbnb: "0.02",
      stakingRewardPoolAplay: "200000",
      liquidityAplay: "300000",
      liquidityTbnb: "0.03",
      markets: [
        "Will BTC close above $95,000 on 10 Dec 2026? (YES/NO)",
        "Arsenal vs Real Madrid — who wins? (UCL, 9 Dec 2026) (Home/Draw/Away)",
      ],
    },
    deployedAtUtc: new Date().toISOString(),
  };
  fs.writeFileSync("deployment-bsctestnet.json", JSON.stringify(deployment, null, 2));
  console.log("\nDeployment record written to deployment-bsctestnet.json");
  console.log("Deployer balance now:", ethers.formatEther(await ethers.provider.getBalance(deployer.address)), "BNB");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
