// Verify AgentPlay on Sourcify (free, no API key) for BSC testnet (chain 97).
// Usage: node scripts/verify-sourcify.mjs <deployed-address>
// Reads the Hardhat build-info for the exact compiler input.
const fs = require("fs");
const path = require("path");

async function main() {
  const address = process.argv[2];
  if (!address || !/^0x[0-9a-fA-F]{40}$/.test(address)) {
    console.error("Usage: node scripts/verify-sourcify.mjs <deployed-address>");
    process.exit(1);
  }
  const buildInfoDir = path.join(__dirname, "..", "artifacts", "build-info");
  const files = fs.readdirSync(buildInfoDir).filter((f) => f.endsWith(".json"));
  if (files.length === 0) throw new Error("No build-info found. Run `npx hardhat compile` first.");
  // Use the newest build-info (matches the deployed bytecode).
  files.sort((a, b) => fs.statSync(path.join(buildInfoDir, b)).mtimeMs - fs.statSync(path.join(buildInfoDir, a)).mtimeMs);
  const buildInfo = JSON.parse(fs.readFileSync(path.join(buildInfoDir, files[0]), "utf8"));
  const standardJson = buildInfo.input;

  const form = new FormData();
  form.append("chain", "97");
  form.append("address", address);
  form.append("files", new Blob([JSON.stringify(standardJson)], { type: "application/json" }), "standard.json");

  const res = await fetch("https://sourcify.dev/server/verify", { method: "POST", body: form });
  const text = await res.text();
  console.log("HTTP", res.status);
  console.log(text.slice(0, 2000));

  // Check status
  const check = await fetch(
    `https://sourcify.dev/server/check-by-addresses?addresses=${address}&chainIds=97`
  );
  console.log("Check:", await check.text());
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
