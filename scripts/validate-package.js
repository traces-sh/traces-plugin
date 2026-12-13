import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { CLI_TARGETS } from "../plugins/traces/scripts/cli.js";

const root = process.cwd();
const required = [
  ".agents/plugins/marketplace.json",
  ".claude-plugin/marketplace.json",
  "plugins/traces/.claude-plugin/plugin.json",
  "plugins/traces/.codex-plugin/plugin.json",
  "plugins/traces/.mcp.json",
  "plugins/traces/skills/setup/SKILL.md",
  "plugins/traces/hooks/hooks.json",
  "plugins/traces/hooks/codex-hooks.json",
  "plugins/traces/scripts/cli.js",
  "plugins/traces/scripts/setup-link.js",
  "plugins/traces/scripts/setup.js",
  "plugins/traces/scripts/publish.js",
  "plugins/traces/scripts/install-cli.js",
  "plugins/traces/scripts/share.js",
  "plugins/traces/scripts/namespace.js",
  "plugins/traces/scripts/log.js",
  "plugins/traces/cli-version.json"
];

for (const file of required) {
  if (!existsSync(path.join(root, file))) throw new Error(`Missing ${file}`);
}

const pin = JSON.parse(readFileSync(path.join(root, "plugins/traces/cli-version.json"), "utf8"));
if (!/^v\d+\.\d+\.\d+$/.test(pin.version ?? "") || pin.repo !== "market-dot-dev/traces-binaries") {
  throw new Error("cli-version.json must pin a vX.Y.Z tag from market-dot-dev/traces-binaries.");
}
for (const target of CLI_TARGETS) {
  if (!/^[0-9a-f]{64}$/.test(pin.sha256?.[target] ?? "")) {
    throw new Error(
      `cli-version.json is missing a SHA-256 for ${target}. Run: node scripts/pin-cli.js ${pin.version}`
    );
  }
}

// The CLI is downloaded on first run; committed binaries bloat every install and clone.
const tracked = spawnSync("git", ["ls-files", "plugins/traces/bin"], {
  cwd: root,
  encoding: "utf8"
});
const committedBinaries = (tracked.stdout ?? "")
  .split("\n")
  .filter((file) => /\/traces(\.exe)?$/.test(file) && existsSync(path.join(root, file)));
if (committedBinaries.length > 0) {
  throw new Error(`Do not commit CLI binaries: ${committedBinaries.join(", ")}`);
}

const mcp = JSON.parse(readFileSync(path.join(root, "plugins/traces/.mcp.json"), "utf8"));
const server = mcp.mcpServers?.traces;
if (server?.type !== "http" || server.url !== "https://mcp.traces.com") {
  throw new Error("The Traces MCP must use https://mcp.traces.com over HTTP transport.");
}

for (const file of required.filter((name) => name.endsWith(".json"))) {
  try {
    JSON.parse(readFileSync(path.join(root, file), "utf8"));
  } catch (error) {
    throw new Error(`${file} is not valid JSON: ${error.message}`);
  }
}

const claudeHooks = JSON.parse(
  readFileSync(path.join(root, "plugins/traces/hooks/hooks.json"), "utf8")
);
if (!claudeHooks.hooks?.Stop || !claudeHooks.hooks?.SessionStart) {
  throw new Error("Claude hooks must include SessionStart and Stop.");
}

const codexManifest = JSON.parse(
  readFileSync(path.join(root, "plugins/traces/.codex-plugin/plugin.json"), "utf8")
);
if (
  !codexManifest.hooks?.hooks?.Stop ||
  !codexManifest.hooks?.hooks?.Interrupt ||
  !codexManifest.hooks?.hooks?.SessionEnd ||
  !codexManifest.hooks?.hooks?.SessionStart
) {
  throw new Error(
    "Codex manifest must include inline SessionStart, Stop, Interrupt, and SessionEnd hooks."
  );
}

if (codexManifest.extensions?.["com.openai"]?.onboardingSkill !== "./skills/setup/SKILL.md") {
  throw new Error("Codex manifest must declare the Traces onboarding skill.");
}

console.log(`Validated ${required.length} required package files.`);
