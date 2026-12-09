import { cliTarget, findCliPath, installCli, loadPin, runCli } from "./cli.js";

async function ensureCli() {
  if (findCliPath()) return;
  console.log(`Downloading Traces CLI ${loadPin().version} for ${cliTarget()}…`);
  const installed = await installCli();
  console.log(`Installed ${installed}`);
}

async function main() {
  try {
    await ensureCli();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
    return;
  }

  const status = runCli(["whoami"], { timeout: 10_000 });
  if (status.status === 0) {
    process.stdout.write(status.stdout || "Traces CLI is already connected.\n");
    return;
  }

  console.log("Traces CLI is not connected. Starting browser login…");
  const login = runCli(["login"], { stdio: "inherit", timeout: 5 * 60_000 });
  process.exitCode = login.status ?? 1;
}

main();
