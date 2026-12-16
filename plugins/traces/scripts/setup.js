import { cliTarget, findCliPath, installCli, loadPin, runCli } from "./cli.js";
import {
  clearConfiguredNamespace,
  loadConfiguredNamespace,
  normalizeNamespace,
  saveConfiguredNamespace
} from "./namespace.js";

const USAGE = "Usage: setup.js [--namespace @slug | --clear-namespace | --list-namespaces]";

function parseArgs(argv) {
  const options = { namespace: undefined, clear: false, list: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--clear-namespace") options.clear = true;
    else if (arg === "--list-namespaces") options.list = true;
    else if (arg === "--namespace") options.namespace = argv[++i] ?? "";
    else if (arg.startsWith("--namespace=")) options.namespace = arg.slice("--namespace=".length);
    else throw new Error(`Unknown argument: ${arg}\n${USAGE}`);
  }
  if ([options.clear, options.list, options.namespace !== undefined].filter(Boolean).length > 1) {
    throw new Error(`Use only one of --namespace, --clear-namespace, or --list-namespaces.\n${USAGE}`);
  }
  if (options.namespace !== undefined && !normalizeNamespace(options.namespace)) {
    throw new Error(`Not a valid namespace: "${options.namespace}"\n${USAGE}`);
  }
  return options;
}

async function ensureCli() {
  if (findCliPath()) return;
  console.log(`Downloading Traces CLI ${loadPin().version} for ${cliTarget()}…`);
  const installed = await installCli();
  console.log(`Installed ${installed}`);
}

function ensureLoggedIn() {
  const status = runCli(["whoami"], { timeout: 10_000 });
  if (status.status === 0) {
    process.stdout.write(status.stdout || "Traces CLI is already connected.\n");
    return true;
  }
  console.log("Traces CLI is not connected. Starting browser login…");
  const login = runCli(["login"], { stdio: "inherit", timeout: 5 * 60_000 });
  return login.status === 0;
}

// Saving a namespace the account can't publish to would make every upload fail.
function assertMember(slug) {
  const result = runCli(["namespace", "list"], { timeout: 30_000 });
  if (result.status !== 0) {
    throw new Error(`Could not list your namespaces: ${(result.stderr || result.stdout).trim()}`);
  }
  const listed = new Set(result.stdout.match(/@[a-zA-Z0-9][a-zA-Z0-9_-]*/g) ?? []);
  if (!listed.has(`@${slug}`)) {
    const available = [...listed].join(", ") || "none";
    throw new Error(`You aren't a member of @${slug}. Your namespaces: ${available}`);
  }
}

function describeNamespace() {
  const slug = loadConfiguredNamespace();
  if (slug) {
    console.log(
      `Sessions are shared to @${slug}, except in folders with their own .tracesrc pin or folder share rule.`
    );
  } else {
    console.log(
      "No plugin namespace is set, so sessions go to the CLI's active namespace unless a folder is pinned."
    );
    console.log("To choose one: setup.js --namespace @slug");
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  await ensureCli();
  if (!ensureLoggedIn()) {
    process.exitCode = 1;
    return;
  }

  if (options.list) {
    // Printed as-is: the agent reads the table and picks the slug.
    const result = runCli(["namespace", "list"], { timeout: 30_000 });
    process.stdout.write(result.stdout || result.stderr);
    process.exitCode = result.status ?? 1;
    return;
  }
  if (options.clear) {
    clearConfiguredNamespace();
    console.log("Cleared the plugin namespace.");
  } else if (options.namespace !== undefined) {
    const slug = normalizeNamespace(options.namespace);
    assertMember(slug);
    const file = saveConfiguredNamespace(slug);
    console.log(`Saved @${slug} to ${file}.`);
  }
  describeNamespace();
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
