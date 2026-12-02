# AgentPlay — deployment runbook (follow-up)

## State (2026-12-02 ~23:20 WAT)
- Contract written, compiled, 10/10 Hardhat tests pass. Deployed size 12,817 bytes.
- Deploy gas measured locally: 2,978,313 gas → 0.0001489 BNB at 0.05 gwei mainnet.
- Frontend artifact `agentplay` build started (check `artifact.status` for slug `agentplay`).
- Git repo committed at `~/workspace/.jarvis/idea-executions/f94abb11-3a47-45e4-bdff-d2cf00c1f64a/scratch`
  (commit a376cbe). No GitHub remote — `gh` is not logged in; pushing needs Neche's GitHub.
- **BLOCKER: deployer has 0 tBNB.** All programmatic faucet routes are blocked
  (official faucet needs hCaptcha; QuickNode needs 0.001 mainnet ETH on the wallet +
  reCAPTCHA; Chainstack needs an API key + mainnet balance).

## Step 1 — fund the deployer (needs the live browser)
- Deployer address: `0x06de07b42b0d97069A5351d2B70B7D8AFC42a818`
  (throwaway testnet keypair; private key in `contracts/.env`, mode 600 — never print it,
  never commit it, never use it for mainnet or real funds.)
- Open https://testnet.bnbchain.org/faucet-smart/ in the browser, paste the address,
  complete the captcha, claim. Expected drip: 0.1 tBNB.
- Verify: `curl -s -X POST https://data-seed-prebsc-1-s1.binance.org:8545 -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","method":"eth_getBalance","params":["0x06de07b42b0d97069A5351d2B70B7D8AFC42a818","latest"],"id":1}'`
  should return ~0x16345785d8a0000 (0.1 tBNB). Budget needed: ~0.075 tBNB total
  (deploy ~0.009 + game pool 0.02 + liquidity 0.03 + gas for ~8 txs).

## Step 2 — deploy to BSC testnet
```bash
cd ~/workspace/.jarvis/idea-executions/f94abb11-3a47-45e4-bdff-d2cf00c1f64a/scratch/contracts
npx hardhat run scripts/deploy.js --network bsctestnet
```
This deploys AgentPlay (local registry ON), claims test ID `agentplay.ai`, funds the game
pool (0.02 tBNB), funds the staking reward pool (200,000 APLAY), creates the two seed
markets, and adds 300,000 APLAY + 0.03 tBNB liquidity on PancakeSwap testnet.
Record lands in `contracts/deployment-bsctestnet.json`. Commit it to the repo.

## Step 3 — verify the source (keyless, via Sourcify)
No BscScan API key exists, so use Sourcify (free, no key). BscScan testnet displays
Sourcify-verified contracts.
```bash
# Build the standard-JSON input from Hardhat's build-info, then:
curl -s -X POST https://sourcify.dev/server/verify \
  -F "chain=97" -F "address=<DEPLOYED>" -F "files=@standard.json"
# Check: https://sourcify.dev/server/check-by-addresses?addresses=<DEPLOYED>&chainIds=97
# And the BscScan testnet page: https://testnet.bscscan.com/address/<DEPLOYED>#code
```
If Sourcify verification fails, note the exact error. Native BscScan verification needs a
free BscScan account API key — a remaining step for Neche if he wants the native badge.

## Step 4 — wire the frontend + verify end to end
- `artifact.edit` slug `agentplay`: set CONFIG.CONTRACT_ADDRESS to the deployed address
  and remove the "deploying" banner.
- Verify via public RPC (no wallet needed): marketCount, getMarket(0/1), rewardPool,
  gameReserve, pair reserves on the PancakeSwap factory.
- Browser verification (wallet connect, Agent ID claim, bet/flip/stake) needs the parent
  agent's live browser — a subagent cannot do it. Ask the parent to run it.

## Step 5 — finish the submission pack
- Write `~/workspace/your_files/agentplay-hackathon-submission/` (submission document)
  with the deployed addresses, verification links, repo link, rules compliance and the
  gas/mainnet section from the README. Report the dApp link + addresses to the parent.
- Do NOT submit to the hackathon survey (https://www.binance.com/en/survey/fb26d2bd25e04329b1ba77c7b3811d23)
  — that needs Neche's Binance login and explicit approval.
