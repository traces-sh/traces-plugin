// Background CLI download started by hooks. One download at a time per machine.
import { closeSync, mkdirSync, openSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { cliTarget, installCli, loadPin, stateDir } from "./cli.js";
import { log } from "./log.js";

const STALE_LOCK_MS = 10 * 60_000;

function acquireLock(lockPath) {
  mkdirSync(path.dirname(lockPath), { recursive: true, mode: 0o700 });
  try {
    closeSync(openSync(lockPath, "wx"));
    return true;
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    if (Date.now() - statSync(lockPath).mtimeMs < STALE_LOCK_MS) return false;
    rmSync(lockPath, { force: true });
    closeSync(openSync(lockPath, "wx"));
    return true;
  }
}

async function main() {
  const version = loadPin().version;
  const lockPath = path.join(stateDir(), "cli", "install.lock");
  if (!acquireLock(lockPath)) return;

  try {
    log(`cli-install started version=${version} target=${cliTarget()}`);
    const installed = await installCli();
    log(`cli-install done version=${version} path=${installed}`);
  } catch (error) {
    log(`cli-install failed version=${version} reason=${error.message}`);
  } finally {
    rmSync(lockPath, { force: true });
  }
}

main();
