# AgentPlay — frontend build spec (for the artifact builder)

## What this is
A single-page dApp for the Binance Wallet / BNB Chain Agent ID Hackathon. It talks to ONE
smart contract (AgentPlay) on **BSC Testnet (chainId 97)** plus the PancakeSwap V2 router
for swaps. All state lives on-chain; the page itself saves nothing.

## Network and addresses (read these exactly — do not guess alternatives)
- Chain: BSC Testnet, chainId 97. Public RPC: https://data-seed-prebsc-1-s1.binance.org:8545
  (fallback: https://bsc-testnet-dataseed.bnbchain.org). Explorer: https://testnet.bscscan.com
- AgentPlay contract address: **NOT DEPLOYED YET — use the placeholder below and show a clear
  banner "Testnet contracts deploying — some buttons will stay disabled until the contract
  address is wired in."** Placeholder: `0x0000000000000000000000000000000000000000`.
  The builder must put the address in ONE config constant at the top of the script
  (`CONFIG.CONTRACT_ADDRESS`) so it can be swapped in with a one-line edit later.
- PancakeSwap V2 router (BSC testnet, verified on-chain via factory()/WETH()):
  `0xD99D1c33F9fC3444f8101754aBC46c52416550D1`
  Factory: `0x6725F303b657a9451d8BA641348b6761A6CC7a17`, WBNB: `0xae13d989daC2f0dEbFf460aC112a837C89BAa7cd`
- Official Agent ID contract (BNB Chain mainnet, for reference only — the dApp reads it
  read-only on mainnet to show whether the connected wallet holds a real Agent ID):
  `0x60b9262456de011f7d15a54cdd8c48baaa8b022f` (SPACE ID Agent ID, ERC-721, non-transferable).
  The testnet contract runs in "local registry" mode: users claim a test `.ai` name inside
  the contract itself via `claimTestId`.

## Contract ABI
Full ABI is in `abi.json` in this folder — use it verbatim. Key functions:
- Reads: `hasAgentId(address)`, `localNames(address)`, `localRegistry()`, `marketCount()`,
  `getMarket(id)` -> (question, outcomes, closeTime, resolveTime, resolved, cancelled,
  winningOutcome, totalStaked, outcomeStakes[3]), `getUserBet(marketId, outcome, user)`,
  `winningsFor(marketId, user)`, `balanceOf`, `staked(address)`, `pendingRewards(address)`,
  `rewardPool()`, `gameReserve()`, `flipPlays(address)`, `flipWins(address)`,
  `MIN_BET/MAX_BET (0.001–0.1 BNB)`, `MIN_FLIP/MAX_FLIP (0.001–0.05 BNB)`,
  `REWARD_RATE_PER_SECOND` (10% APY equivalent).
- Writes: `claimTestId(string name)` (name must end ".ai"), `bet(marketId, outcome)` payable,
  `claimWinnings(marketId)`, `claimRefund(marketId)`, `flip(bool guessHeads)` payable (win pays
  1.9x), `stake(uint256)` (needs prior ERC20 `approve` of the contract for the amount),
  `unstake(uint256)`, `claimRewards()`.

## Library
Use ethers.js v6 from a CDN (e.g. https://cdn.jsdelivr.net/npm/ethers@6.13.0/dist/ethers.umd.min.js).
Connect via `window.ethereum` (MetaMask / injected wallet). If no wallet is present, the page
must still load and show all read-only data (markets, stats) via the public RPC, with a clear
"Connect wallet" prompt for any action. If the wallet is on the wrong chain, offer a
one-click switch to BSC Testnet (chainId 97). Every write must go through the user's wallet
confirmation — never sign or send anything silently, never request unlimited token approvals
(always approve the exact amount for the action at hand).

## Sections (all four, in this order)
1. **Agent ID (top card):** connected address, whether it holds an Agent ID (on-chain
   `hasAgentId` check), and — while the testnet contract is in local mode — a "Claim a test
   Agent ID" input (e.g. `yourname.ai`) with a Claim button. The Prediction, Game and
   Staking sections are visibly locked ("Requires an Agent ID") until `hasAgentId` is true.
   Also show the real mainnet Agent ID status read-only (balanceOf on the mainnet contract)
   as a separate line, labelled "Mainnet Agent ID (read-only)".
2. **Predictions:** list every market from `marketCount()`/`getMarket()`. Each card shows the
   question, outcomes (2-outcome markets: YES/NO; 3-outcome: Home/Draw/Away), close/resolve
   times, total staked per outcome, and a bet form (outcome buttons + BNB amount, min 0.001,
   max 0.1). After a market resolves, show "Claim winnings" (with the `winningsFor` amount)
   or "Claim refund" where applicable. Seed markets at deploy time will be: "Will BTC close
   above $95,000 on 10 Dec 2026?" (YES/NO) and "Arsenal vs Real Madrid — who wins?
   (UCL, 9 Dec 2026)" (Home/Draw/Away).
3. **Swap:** tBNB <-> APLAY via the PancakeSwap V2 router. Amount input, live quote via
   `router.getAmountsOut`, slippage note, Swap button. APLAY is the AgentPlay contract's own
   ERC20 token (18 decimals). Swapping APLAY -> tBNB needs an exact-amount `approve` first.
   Show a visible risk warning: "Swapping involves risk. Prices move; only swap what you
   can afford to lose. This is a testnet demo using test tokens with no real value."
4. **Game — AgentFlip:** a coin-flip game. Stake 0.001–0.05 tBNB, pick Heads or Tails, Play.
   Win pays 1.9x instantly from the on-chain game pool. Show the player's plays/wins and
   the current game pool size (`gameReserve`). Note under the game: "Outcome uses the
   previous block hash — fair for a testnet demo; a production version would use Chainlink VRF."
5. **Staking:** stake APLAY to earn rewards. Show APLAY balance, staked balance, pending
   rewards (live-updating), reward pool size, and Stake / Unstake / Claim buttons. State the
   rate factually: "Rewards accrue at the contract's fixed rate (10% per year equivalent),
   paid from a fixed reward pool." Include a risk warning: "Staking rewards come from a
   fixed pool and can run out. Staking involves risk; this is not a promise of returns."

## Design and copy rules
- Dark, clean, game-night feel; mobile-friendly; one page, sections stacked.
- Never use the words "Binance" or "BNB" in the product name or branding (hackathon rule:
  no impersonating the Binance brand). The product name is **AgentPlay**, token **APLAY**.
- Never promise returns: no "passive income", "automatic money-making", "guaranteed profit"
  or similar language anywhere.
- Footer: contract address (placeholder until deployed) with a BscScan testnet link,
  PancakeSwap router address, "Source code: open-source repo (GitHub link to be added)",
  and "Built for the Agent ID Hackathon — testnet demo, test tokens only, no real value."

## Behaviour notes
- Refresh read-only data (markets, balances, rewards) every ~15 seconds and after every
  successful transaction.
- Show transaction status (pending -> confirmed / failed) and link each confirmed tx to
  testnet.bscscan.com.
- Handle reverts gracefully with the reason shown in plain words (e.g. "You need an Agent ID
  first" when the gate reverts).
