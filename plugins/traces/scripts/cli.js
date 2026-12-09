import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  accessSync,
  chmodSync,
  constants,
  createWriteStream,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync
} from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Targets published to market-dot-dev/traces-binaries by release-cli.yml.
export const CLI_TARGETS = [
  "darwin-arm64",
  "darwin-x64",
  "linux-arm64",
  "linux-x64",
  "windows-x64"
];

export function cliTarget(platform = process.platform, arch = process.arch) {
  const os = platform === "win32" ? "windows" : platform;
  return `${os}-${arch}`;
}

export function assetName(target) {
  return target.startsWith("windows-") ? `traces-${target}.exe` : `traces-${target}`;
}

function executableName(target) {
  return target.startsWith("windows-") ? "traces.exe" : "traces";
}

export function stateDir(env = process.env) {
  return env.TRACES_PLUGIN_STATE_DIR ?? path.join(homedir(), ".traces-plugin");
}

export function loadPin() {
  return JSON.parse(readFileSync(path.join(root, "cli-version.json"), "utf8"));
}

function defaults(options) {
  const env = options.env ?? process.env;
  return {
    env,
    pin: options.pin ?? loadPin(),
    target: options.target ?? cliTarget(),
    stateDir: options.stateDir ?? stateDir(env),
    baseUrl: options.baseUrl ?? env.TRACES_CLI_DOWNLOAD_BASE
  };
}

export function cachedCliPath(options = {}) {
  const { pin, target, stateDir: dir } = defaults(options);
  return path.join(dir, "cli", pin.version, target, executableName(target));
}

function isExecutable(file) {
  try {
    accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

// Resolution order: explicit override, a locally staged binary (development),
// then the checksum-verified download cache. Never searches PATH.
export function findCliPath(options = {}) {
  const resolved = defaults(options);
  if (resolved.env.TRACES_CLI_PATH) return resolved.env.TRACES_CLI_PATH;

  const staged = path.join(root, "bin", resolved.target, executableName(resolved.target));
  if (isExecutable(staged)) return staged;

  const cached = cachedCliPath(resolved);
  return isExecutable(cached) ? cached : null;
}

export function resolveCliPath(options = {}) {
  const found = findCliPath(options);
  if (found) return found;
  const { pin, target } = defaults(options);
  throw new Error(
    `Traces CLI ${pin.version} is not installed for ${target} yet. ` +
      "Run the Traces setup command to download it."
  );
}

function hashingStream(hash) {
  return new Transform({
    transform(chunk, _encoding, callback) {
      hash.update(chunk);
      callback(null, chunk);
    }
  });
}

function pruneOtherVersions(dir, keepVersion) {
  const versionsDir = path.join(dir, "cli");
  for (const entry of readdirSync(versionsDir, { withFileTypes: true })) {
    if (entry.isDirectory() && entry.name !== keepVersion) {
      rmSync(path.join(versionsDir, entry.name), { recursive: true, force: true });
    }
  }
}

// Download the pinned CLI for this machine, verify its SHA-256, and install it
// atomically into the cache. Returns the executable path.
export async function installCli(options = {}) {
  const resolved = defaults(options);
  const existing = findCliPath(resolved);
  if (existing) return existing;

  const { pin, target } = resolved;
  const expected = pin.sha256?.[target];
  if (!expected) {
    throw new Error(
      `Traces does not publish a CLI for ${target}. Supported: ${Object.keys(pin.sha256 ?? {}).join(", ")}. ` +
        "Set TRACES_CLI_PATH to a Traces CLI executable instead."
    );
  }

  const base = resolved.baseUrl ?? `https://github.com/${pin.repo}/releases/download`;
  const url = `${base}/${pin.version}/${assetName(target)}`;
  const destination = cachedCliPath(resolved);
  const partial = `${destination}.${process.pid}.partial`;
  mkdirSync(path.dirname(destination), { recursive: true, mode: 0o700 });

  try {
    const response = await fetch(url);
    if (!response.ok || !response.body) {
      throw new Error(`Downloading ${url} failed with HTTP ${response.status}.`);
    }
    const hash = createHash("sha256");
    await pipeline(
      Readable.fromWeb(response.body),
      hashingStream(hash),
      createWriteStream(partial)
    );

    const actual = hash.digest("hex");
    if (actual !== expected) {
      throw new Error(
        `Checksum mismatch for ${assetName(target)}: expected ${expected}, got ${actual}.`
      );
    }
    if (!target.startsWith("windows-")) chmodSync(partial, 0o755);
    renameSync(partial, destination);
  } finally {
    rmSync(partial, { force: true });
  }

  pruneOtherVersions(resolved.stateDir, pin.version);
  return destination;
}

// Run one of the plugin's scripts detached so the calling hook returns immediately.
export function spawnDetachedScript(script, args = [], options = {}) {
  const child = spawn(process.execPath, [path.join(root, "scripts", script), ...args], {
    env: options.env ?? process.env,
    detached: true,
    stdio: "ignore"
  });
  child.unref();
  return child.pid;
}

// Start a lock-guarded download so hooks never wait on the network.
export function startBackgroundInstall(options = {}) {
  return spawnDetachedScript("install-cli.js", [], options);
}

export function runCli(args, options = {}) {
  const cli = resolveCliPath();
  return spawnSync(cli, args, {
    cwd: options.cwd ?? process.cwd(),
    env: { ...process.env, ...(options.env ?? {}) },
    encoding: "utf8",
    stdio: options.stdio ?? "pipe",
    timeout: options.timeout ?? 30_000
  });
}
