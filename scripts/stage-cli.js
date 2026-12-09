import { chmodSync, copyFileSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";

const source = process.env.TRACES_CLI_BIN;
if (!source) {
  console.error("Set TRACES_CLI_BIN to a built Traces CLI executable.");
  process.exit(1);
}

const platform = process.platform === "win32" ? "windows" : process.platform;
const target = `${platform}-${process.arch}`;
const filename = process.platform === "win32" ? "traces.exe" : "traces";
const destination = path.resolve("plugins/traces/bin", target, filename);

if (!existsSync(source)) {
  console.error(`CLI binary does not exist: ${source}`);
  process.exit(1);
}

mkdirSync(path.dirname(destination), { recursive: true });
copyFileSync(source, destination);
if (process.platform !== "win32") chmodSync(destination, 0o755);
console.log(`Staged ${destination}`);
