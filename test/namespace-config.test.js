import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chooseShareTarget, loadConfiguredNamespace } from "../plugins/traces/scripts/namespace.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const scripts = path.join(root, "plugins/traces/scripts");

function tempDir(t) {
  const dir = mkdtempSync(path.join(tmpdir(), "traces-plugin-ns-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// A project folder nested two levels down, so pins and rules can sit on an ancestor.
function project(t) {
  const base = tempDir(t);
  const cwd = path.join(base, "code", "app");
  mkdirSync(cwd, { recursive: true });
  return { base, cwd };
}

test("the plugin namespace applies when nothing else pins the folder", (t) => {
  const { cwd } = project(t);
  const choice = chooseShareTarget({ configured: "acme", cwd, shareRules: {} });
  assert.equal(choice.target, "@acme");
});

test("no plugin namespace leaves the destination to the CLI", (t) => {
  const { cwd } = project(t);
  assert.equal(chooseShareTarget({ configured: null, cwd, shareRules: {} }).target, null);
});

test("a .tracesrc pin in a parent folder wins over the plugin namespace", (t) => {
  const { base, cwd } = project(t);
  writeFileSync(path.join(base, "code", ".tracesrc"), "namespace = @other\n");
  assert.equal(chooseShareTarget({ configured: "acme", cwd, shareRules: {} }).target, null);
});

test("a .tracesrc without a namespace line is not a pin", (t) => {
  const { cwd } = project(t);
  writeFileSync(path.join(cwd, ".tracesrc"), "# empty\n");
  assert.equal(chooseShareTarget({ configured: "acme", cwd, shareRules: {} }).target, "@acme");
});

test("a folder share rule of off is never overridden", (t) => {
  const { base, cwd } = project(t);
  const shareRules = { [path.join(base, "code")]: "off" };
  assert.equal(chooseShareTarget({ configured: "acme", cwd, shareRules }).target, null);
});

test("a share rule on a sibling folder with a shared prefix does not match", (t) => {
  const { base, cwd } = project(t);
  // ".../code/app-old" must not cover ".../code/app".
  const shareRules = { [path.join(base, "code", "app-old")]: "off" };
  assert.equal(chooseShareTarget({ configured: "acme", cwd, shareRules }).target, "@acme");
});

test("config.json accepts the slug with or without @ and rejects bad values", (t) => {
  const state = tempDir(t);
  const env = { TRACES_PLUGIN_STATE_DIR: state };
  const file = path.join(state, "config.json");

  writeFileSync(file, '{ "namespace": "@acme" }');
  assert.equal(loadConfiguredNamespace(env), "acme");
  writeFileSync(file, '{ "namespace": "acme" }');
  assert.equal(loadConfiguredNamespace(env), "acme");
  writeFileSync(file, '{ "namespace": "not a slug" }');
  assert.throws(() => loadConfiguredNamespace(env), /Invalid namespace/);
  writeFileSync(file, "{ broken");
  assert.throws(() => loadConfiguredNamespace(env), /Cannot read/);
});

// Fake CLI: records every call, prints `rules` for `share config`, lists @me and @acme
// for `namespace list`, and reports a successful share.
function fakeCli(dir, rules = {}) {
  const calls = path.join(dir, "calls");
  const rulesFile = path.join(dir, "rules.json");
  writeFileSync(rulesFile, JSON.stringify({ rules }));
  const success = JSON.stringify({
    ok: true,
    data: { traceId: "t1", sharedUrl: "https://traces.com/s/abc", visibility: "private" }
  });
  const script = `#!/bin/sh
echo "$@" >> '${calls}'
case "$1 $2" in
  "share config") cat '${rulesFile}' ;;
  "namespace list") printf '   @me  Me  admin\\n * org  @acme  Acme  member\\n' ;;
  "whoami"*) echo "Logged in as me" ;;
  share*) printf '%s\\n' '${success}' ;;
esac
exit 0
`;
  const cli = path.join(dir, "traces");
  writeFileSync(cli, script, { mode: 0o755 });
  return { cli, calls };
}

function runScript(script, args, dir, cli) {
  return spawnSync(process.execPath, [path.join(scripts, script), ...args], {
    env: { ...process.env, TRACES_CLI_PATH: cli, TRACES_PLUGIN_STATE_DIR: dir },
    encoding: "utf8"
  });
}

function shareCalls(calls) {
  return readFileSync(calls, "utf8")
    .split("\n")
    .filter((line) => line.startsWith("share --") || line.startsWith("share @"));
}

test("share.js passes the plugin namespace to traces share", (t) => {
  const dir = tempDir(t);
  const { cwd } = project(t);
  const { cli, calls } = fakeCli(dir);
  writeFileSync(path.join(dir, "config.json"), '{ "namespace": "@acme" }');

  runScript("share.js", ["codex", "/tmp/session.jsonl", cwd], dir, cli);

  assert.deepEqual(shareCalls(calls), [
    "share @acme --source-path /tmp/session.jsonl --agent codex --visibility private --json"
  ]);
});

test("share.js leaves a pinned project to its .tracesrc", (t) => {
  const dir = tempDir(t);
  const { cwd } = project(t);
  const { cli, calls } = fakeCli(dir);
  writeFileSync(path.join(dir, "config.json"), '{ "namespace": "@acme" }');
  writeFileSync(path.join(cwd, ".tracesrc"), "namespace = @other\n");

  runScript("share.js", ["codex", "/tmp/session.jsonl", cwd], dir, cli);

  assert.deepEqual(shareCalls(calls), [
    "share --source-path /tmp/session.jsonl --agent codex --visibility private --json"
  ]);
});

test("share.js skips the upload when it can't check the session folder", (t) => {
  const dir = tempDir(t);
  const { cli, calls } = fakeCli(dir);
  writeFileSync(path.join(dir, "config.json"), '{ "namespace": "@acme" }');

  const result = runScript("share.js", ["codex", "/tmp/session.jsonl", ""], dir, cli);

  assert.equal(result.status, 0, "share.js must never fail");
  assert.equal(existsSync(calls), false, "no CLI call should be made");
  assert.match(
    readFileSync(path.join(dir, "publish.log"), "utf8"),
    /failed agent=codex code=NAMESPACE_CONFIG reason=hook input had no cwd/
  );
});

test("setup.js saves a namespace the user belongs to", (t) => {
  const dir = tempDir(t);
  const { cli } = fakeCli(dir);

  const result = runScript("setup.js", ["--namespace", "@acme"], dir, cli);

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(readFileSync(path.join(dir, "config.json"), "utf8")), {
    namespace: "@acme"
  });
  assert.match(result.stdout, /Sessions are shared to @acme/);
});

test("setup.js refuses a namespace the user doesn't belong to", (t) => {
  const dir = tempDir(t);
  const { cli } = fakeCli(dir);

  const result = runScript("setup.js", ["--namespace", "@nope"], dir, cli);

  assert.equal(result.status, 1);
  assert.match(result.stderr, /You aren't a member of @nope\. Your namespaces: @me, @acme/);
  assert.equal(existsSync(path.join(dir, "config.json")), false);
});

test("setup.js --list-namespaces prints the CLI's namespace list", (t) => {
  const dir = tempDir(t);
  const { cli } = fakeCli(dir);

  const result = runScript("setup.js", ["--list-namespaces"], dir, cli);

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /@acme/);
  assert.equal(existsSync(path.join(dir, "config.json")), false);
});

test("setup.js --clear-namespace removes the saved namespace", (t) => {
  const dir = tempDir(t);
  const { cli } = fakeCli(dir);
  writeFileSync(path.join(dir, "config.json"), '{ "namespace": "@acme" }');

  const result = runScript("setup.js", ["--clear-namespace"], dir, cli);

  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(path.join(dir, "config.json")), false);
  assert.match(result.stdout, /No plugin namespace is set/);
});

// The setup prompts tell the agent to look for this phrase before asking which
// namespace to use. Rewording it in setup.js must update the prompts too.
test("setup prompts quote the helper's no-namespace message", () => {
  const phrase = "No plugin namespace is set";
  const pluginRoot = path.join(root, "plugins/traces");
  assert.ok(readFileSync(path.join(scripts, "setup.js"), "utf8").includes(phrase));
  for (const file of ["commands/setup.md", "skills/setup/SKILL.md"]) {
    assert.ok(readFileSync(path.join(pluginRoot, file), "utf8").includes(phrase), file);
  }
});
