import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { assetName, cliTarget, findCliPath, installCli } from "../plugins/traces/scripts/cli.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const scripts = path.join(root, "plugins/traces/scripts");
const target = cliTarget();
const binary = Buffer.from("#!/bin/sh\necho traces-test\n");
const sha256 = createHash("sha256").update(binary).digest("hex");

// A local stand-in for the traces-binaries release download endpoint.
async function releaseServer(t, body = binary) {
  const requests = [];
  const server = createServer((request, response) => {
    requests.push(request.url);
    if (request.url === `/v9.9.9/${assetName(target)}`) {
      response.end(body);
    } else {
      response.statusCode = 404;
      response.end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return { baseUrl: `http://127.0.0.1:${server.address().port}`, requests };
}

function tempStateDir(t) {
  const dir = mkdtempSync(path.join(tmpdir(), "traces-plugin-state-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const pin = (hash = sha256) => ({ version: "v9.9.9", repo: "unused", sha256: { [target]: hash } });
const noOverride = { TRACES_CLI_PATH: "" };

test("first run downloads the pinned CLI and later runs reuse it", async (t) => {
  const { baseUrl, requests } = await releaseServer(t);
  const options = { pin: pin(), baseUrl, stateDir: tempStateDir(t), env: noOverride };

  assert.equal(findCliPath(options), null);
  const installed = await installCli(options);
  assert.deepEqual(readFileSync(installed), binary);
  assert.equal(findCliPath(options), installed);

  await installCli(options);
  assert.equal(requests.length, 1, "second install should use the cache");
});

test("a checksum mismatch installs nothing", async (t) => {
  const { baseUrl } = await releaseServer(t, Buffer.from("tampered"));
  const options = { pin: pin(), baseUrl, stateDir: tempStateDir(t), env: noOverride };

  await assert.rejects(installCli(options), /Checksum mismatch/);
  assert.equal(findCliPath(options), null);
  const versionDir = path.join(options.stateDir, "cli", "v9.9.9", target);
  assert.deepEqual(readdirSync(versionDir), [], "no partial download should remain");
});

test("installing a new pin removes older CLI versions", async (t) => {
  const { baseUrl } = await releaseServer(t);
  const stateDir = tempStateDir(t);
  const oldVersion = path.join(stateDir, "cli", "v0.0.1", target);
  mkdirSync(oldVersion, { recursive: true });
  writeFileSync(path.join(oldVersion, "traces"), "old");

  await installCli({ pin: pin(), baseUrl, stateDir, env: noOverride });
  assert.deepEqual(readdirSync(path.join(stateDir, "cli")), ["v9.9.9"]);
});

test("an unpublished platform gets a clear error", async (t) => {
  const options = { pin: pin(), target: "plan9-mips", stateDir: tempStateDir(t), env: noOverride };
  await assert.rejects(
    installCli(options),
    /does not publish a CLI for plan9-mips.*TRACES_CLI_PATH/s
  );
});

test("publish hook without a CLI starts a download instead of blocking", async (t) => {
  const stateDir = tempStateDir(t);
  const result = spawnSync(process.execPath, [path.join(scripts, "publish.js"), "codex"], {
    env: {
      ...process.env,
      TRACES_CLI_PATH: "",
      TRACES_PLUGIN_STATE_DIR: stateDir,
      // Nothing listens here, so the background download fails fast and is logged.
      TRACES_CLI_DOWNLOAD_BASE: "http://127.0.0.1:9"
    },
    input: JSON.stringify({ transcript_path: "/tmp/codex-session.jsonl" }),
    encoding: "utf8"
  });

  assert.equal(result.status, 0);
  assert.equal(result.stdout, "");
  const logPath = path.join(stateDir, "publish.log");
  assert.match(
    readFileSync(logPath, "utf8"),
    /skip agent=codex reason=cli-not-installed \(download started\)/
  );

  // Let the detached downloader finish before cleanup removes its state directory.
  for (
    let attempt = 0;
    attempt < 100 && !/cli-install failed/.test(readFileSync(logPath, "utf8"));
    attempt++
  ) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.match(readFileSync(logPath, "utf8"), /cli-install failed version=v0\.6\.\d+/);
  assert.ok(
    !existsSync(path.join(stateDir, "cli", "install.lock")),
    "the download lock should be released"
  );
});
