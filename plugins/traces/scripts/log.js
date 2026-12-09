import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { stateDir } from "./cli.js";

// Hook activity log. Hooks must never fail the agent session, so logging is best effort.
export function log(message) {
  try {
    const dir = stateDir();
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    appendFileSync(path.join(dir, "publish.log"), `${new Date().toISOString()} ${message}\n`, {
      mode: 0o600
    });
  } catch {
    // Ignore: an unwritable log must not break the hook.
  }
}
