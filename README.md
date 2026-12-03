# AgentPlay

A single-contract dApp for the **Binance Wallet / BNB Chain Agent ID Hackathon**
(submissions 18 Nov – 9 Dec 2026, 60,000 USDC pool). Prediction markets, token swaps,
a play-to-earn coin-flip game and staking — all gated by holding a Binance Agent ID (`.ai`).

- **Live dApp (BSC Testnet):** hosted artifact, slug `agentplay` — wired to the deployed contract below
- **Contract:** `contracts/AgentPlay.sol` — one consolidated contract (token + hub)
- **Status:** DEPLOYED on BSC testnet 2026-12-03 (contract `0x4BBdcE0C7E5FB66687747509f7a745782D75810D`, Sourcify exact match, seeded + liquid). No real funds have been spent. Nothing has been submitted to the hackathon yet.

## What it does

| Section | What happens on-chain |
|---|---|
| **Predictions** | Owner creates markets (YES/NO or Home/Draw/Away). Agent ID holders bet 0.001–0.1 BNB. Owner resolves; winners split the pool pro-rata minus a 2% fee. Cancelled markets refund everyone. |
| **Swap** | APLAY ↔ tBNB through the PancakeSwap V2 router on BSC testnet (router `0xD99D1c33F9fC3444f8101754aBC46c52416550D1`, verified on-chain). |
| **Game — AgentFlip** | Coin flip, 0.001–0.05 BNB per flip. Win pays 1.9x from the on-chain game pool. Outcome uses the previous block hash + sender + nonce (fine for a testnet demo; a production mainnet version should use Chainlink VRF). |
| **Staking** | Stake APLAY, earn rewards at the contract's fixed rate (10% per year equivalent), paid from a fixed reward pool. Unstake any time. |

## Agent ID gating

Every gated action (`bet`, `flip`, `stake`, `claimWinnings`, `claimRefund`) requires the
caller to hold an Agent ID. The contract checks this in two modes:

- **Mainnet mode:** reads `balanceOf()` on the official SPACE ID Agent ID contract
  `0x60b9262456de011f7d15a54cdd8c48baaa8b022f` (ERC-721, non-transferable).
  Verified live: the project owner's wallet `0xeEECdbFF81bE9D2EE3e18B98Fb735c73EafeD4Fe`
  (`neche.ai`) holds exactly 1 Agent ID there.
- **Local mode (testnet):** users claim a test `.ai` name inside the contract via
  `claimTestId`. Local mode can only ever be turned **off** (`disableLocalRegistry` is
  one-way), so a mainnet deployment with local mode off can never accept fake IDs.

## The contract

`AgentPlay` is one contract that **is** the APLAY token (ERC20, fixed 10,000,000 supply,
no mint function) and the hub for predictions, the game and staking.

- Solidity 0.8.24, OpenZeppelin ERC20 / Ownable / ReentrancyGuard.
- Deployed bytecode: **12,817 bytes** (limit 24,576). Deployment gas: **2,978,313**.
- Tests: `npx hardhat test` — 10 tests, all passing (market lifecycle, refunds, flip
  accounting, staking accrual at ~10% APY, owner-permission boundaries).

### Owner permissions (disclosed, per hackathon rules)

| Function | What it can do |
|---|---|
| `createMarket` / `resolveMarket` / `cancelMarket` | Run prediction markets. Resolution only after the market's resolve time. |
| `fundGamePool` / `withdrawGameReserve` | Seed / reclaim the flip payout pool (owner's own BNB). |
| `fundRewards` | Top up the APLAY staking reward pool (owner's own APLAY). |
| `withdrawFees` | Withdraw the accumulated 2% market fees only. |
| `disableLocalRegistry` | Permanently turn off test IDs. One-way. |
| `transferOwnership` / `renounceOwnership` | Standard OpenZeppelin ownership. |

The owner **cannot** withdraw prediction escrow or staked APLAY, cannot mint tokens, and
cannot change the fee, the flip payout (1.9x) or the staking reward rate — all are constants.

## Deployment

### Testnet (done first — free)
```bash
cd contracts
# 1. Fund the throwaway deployer with test BNB from the official faucet:
#    https://testnet.bnbchain.org/faucet-smart/  (captcha; 0.1 tBNB per claim)
#    Deployer address is in contracts/.env (never commit it).
# 2. Deploy + seed (markets, game pool, reward pool, PancakeSwap liquidity):
npx hardhat run scripts/deploy.js --network bsctestnet
```
Deployment record lands in `contracts/deployment-bsctestnet.json`.

### Mainnet (NOT done — needs the owner's explicit approval)
Single-contract deployment measured at **2,978,313 gas**. At the live gas price of
**0.05 gwei** (checked 2026-12-02) that is **~0.000149 BNB** — just inside the owner's
current wallet balance of ~0.000152 BNB, leaving almost nothing over. At 1 gwei it would
cost ~0.003 BNB and is unaffordable without a top-up. Mainnet deployment is therefore
possible only while gas stays at 0.05 gwei, and it would spend essentially the whole
balance. It is a deliberate, separate decision — it has not been done and will not be
done without the owner's explicit go-ahead at the time.

## Hackathon rules — honest status

Read from the official Binance announcement
(https://www.binance.com/en/support/announcement/detail/95f5dbe0ea674a48a739b59e046648bf):

- The rules say contracts must be "deployed on BNB Chain" with source "verified on
  BscScan" and open-sourced. They never use the word "mainnet" and never explicitly
  forbid testnet.
- **But:** both awards are measured on mainnet Agent ID activity. The Pioneer Award ranks
  by interacting Agent ID addresses / volume / tx count, and the Innovation Award requires
  the product to be live with **at least 30 Agent ID addresses** having interacted with
  the contracts during the Submission Period. Agent IDs exist only on mainnet, so a
  testnet-only deployment **cannot** accumulate those interactions. Testnet satisfies the
  letter of the deployment rule; it does not satisfy the competitive substance. The
  mainnet deployment step above is what unlocks real eligibility.
- Red lines respected: no QR-code/pairing-code login (standard wallet connect only);
  every asset-moving action goes through the user's own wallet confirmation; no silent
  transfers; no unlimited approvals (exact-amount approvals only); no Binance brand
  impersonation (the name is AgentPlay, token APLAY); no seed phrases or private keys
  collected; no promises of returns ("passive income" language is absent — the staking
  rate is stated factually with a risk warning, and trading pages carry risk warnings);
  Agent ID is never used to look up other people's wallets.

## Repo layout

```
contracts/            Hardhat project: AgentPlay.sol, tests, deploy script
contracts/deployment-bsctestnet.json   (after testnet deploy)
frontend-spec/        Frontend build spec + contract ABI used by the hosted dApp
```

## License

MIT.
