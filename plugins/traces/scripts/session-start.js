import { findCliPath, runCli, startBackgroundInstall } from "./cli.js";

const agent = process.argv[2] ?? "unknown";

function notify(message) {
  // Claude Code shows systemMessage to the user. Other hosts safely ignore unknown output.
  process.stdout.write(`${JSON.stringify({ systemMessage: message })}\n`);
}

function main() {
  try {
    if (!findCliPath()) {
      startBackgroundInstall();
      notify(
        `Traces is downloading its CLI for ${agent} in the background. ` +
          "Run the Traces setup command once to finish connecting private session publishing."
      );
      return;
    }
    if (runCli(["whoami"], { timeout: 5_000 }).status === 0) return;
  } catch {
    // Problems are reported by setup; they must not break the agent session.
  }

  notify(
    `Traces publishing is not connected for ${agent}. ` +
      "Run the Traces setup command once to enable private session publishing."
  );
}

main();
