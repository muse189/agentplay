// Verify AgentPlay on Sourcify API v2 (free, no API key) for BSC testnet (chain 97).
// Usage: node scripts/verify-sourcify.mjs <deployed-address>
// Reads the Hardhat build-info for the exact compiler input.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function main() {
  const address = process.argv[2];
  if (!address || !/^0x[0-9a-fA-F]{40}$/.test(address)) {
    console.error("Usage: node scripts/verify-sourcify.mjs <deployed-address>");
    process.exit(1);
  }
  const buildInfoDir = path.join(__dirname, "..", "artifacts", "build-info");
  const files = fs.readdirSync(buildInfoDir).filter((f) => f.endsWith(".json"));
  if (files.length === 0) throw new Error("No build-info found. Run `npx hardhat compile` first.");
  files.sort((a, b) => fs.statSync(path.join(buildInfoDir, b)).mtimeMs - fs.statSync(path.join(buildInfoDir, a)).mtimeMs);
  const buildInfo = JSON.parse(fs.readFileSync(path.join(buildInfoDir, files[0]), "utf8"));
  const standardJson = buildInfo.input;
  const compilerVersion = buildInfo.solcLongVersion || buildInfo.solcVersion;
  console.log("Compiler version:", compilerVersion);
  // contractIdentifier is "path:ContractName", e.g. "contracts/AgentPlay.sol:AgentPlay".
  const sourcePath = Object.keys(standardJson.sources).find((s) => s.endsWith("AgentPlay.sol")) || Object.keys(standardJson.sources)[0];
  const contractIdentifier = `${sourcePath}:AgentPlay`;
  console.log("Contract identifier:", contractIdentifier);

  const res = await fetch(`https://sourcify.dev/server/v2/verify/97/${address}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": "agentplay-verify/1.0 (hackathon submission)",
    },
    body: JSON.stringify({ stdJsonInput: standardJson, compilerVersion, contractIdentifier }),
  });
  const text = await res.text();
  console.log("POST /v2/verify HTTP", res.status);
  console.log(text.slice(0, 2000));

  let verificationId = null;
  try {
    const j = JSON.parse(text);
    verificationId = j.verificationId;
  } catch { /* not JSON */ }

  if (verificationId) {
    // Poll the verification job briefly.
    for (let i = 0; i < 6; i++) {
      await new Promise((r) => setTimeout(r, 5000));
      const st = await fetch(`https://sourcify.dev/server/v2/verify/${verificationId}`);
      console.log(`Status poll ${i + 1}: HTTP`, st.status, (await st.text()).slice(0, 800));
      if (st.status !== 200) break;
    }
  }

  // Final check: is the contract in the repository now?
  const check = await fetch(
    `https://sourcify.dev/server/v2/contract/97/${address}?fields=metadata,abi,sources`
  );
  const checkText = await check.text();
  console.log("GET /v2/contract HTTP", check.status);
  console.log(checkText.slice(0, 1500));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
