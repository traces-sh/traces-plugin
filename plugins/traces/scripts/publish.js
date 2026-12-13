import { readFileSync } from "node:fs";
import { findCliPath, spawnDetachedScript, startBackgroundInstall } from "./cli.js";
import { log } from "./log.js";

const agent = process.argv[2] ?? "unknown";

function readHookInput() {
  try {
    return JSON.parse(readFileSync(0, "utf8"));
  } catch {
    return {};
  }
}

function main() {
  const input = readHookInput();
  const sourcePath = input.transcript_path ?? input.transcriptPath;
  if (!sourcePath) {
    log(`skip agent=${agent} reason=no-transcript-path`);
    return;
  }

  try {
    if (!findCliPath()) {
      // First run: fetch the CLI in the background. The next hook publishes the
      // whole transcript, so nothing is lost by skipping this one.
      startBackgroundInstall();
      log(`skip agent=${agent} reason=cli-not-installed (download started)`);
      return;
    }

    // share.js runs the upload and logs "published ... url=" or "failed ... reason=".
    // cwd lets share.js respect project .tracesrc pins before applying the plugin namespace.
    const cwd = input.cwd ?? "";
    const pid = spawnDetachedScript("share.js", [agent, sourcePath, cwd]);
    log(`started agent=${agent} pid=${pid} source=${sourcePath}`);
  } catch (error) {
    // Publishing must never block or fail the agent session.
    log(`skip agent=${agent} reason=${error.message}`);
  }
}

main();
