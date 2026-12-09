// Pin the Traces CLI release the plugin downloads on first run.
// Usage: node scripts/pin-cli.js v0.6.49
import { writeFileSync } from "node:fs";
import path from "node:path";
import { assetName, CLI_TARGETS } from "../plugins/traces/scripts/cli.js";

const repo = "market-dot-dev/traces-binaries";
const version = process.argv[2];
if (!/^v\d+\.\d+\.\d+$/.test(version ?? "")) {
  console.error("Usage: node scripts/pin-cli.js vX.Y.Z");
  process.exit(1);
}

const sha256 = {};
for (const target of CLI_TARGETS) {
  const url = `https://github.com/${repo}/releases/download/${version}/${assetName(target)}.sha256`;
  const response = await fetch(url);
  if (!response.ok) {
    console.error(`Could not fetch ${url} (${response.status})`);
    process.exit(1);
  }
  const hash = (await response.text()).trim().split(/\s+/)[0];
  if (!/^[0-9a-f]{64}$/.test(hash)) {
    console.error(`Unexpected checksum format in ${url}`);
    process.exit(1);
  }
  sha256[target] = hash;
}

const pinPath = path.resolve("plugins/traces/cli-version.json");
writeFileSync(pinPath, `${JSON.stringify({ version, repo, sha256 }, null, 2)}\n`);
console.log(`Pinned Traces CLI ${version} for ${CLI_TARGETS.join(", ")}`);
