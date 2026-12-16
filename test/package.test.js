import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const scripts = path.join(root, "plugins/traces/scripts");

function fakeCli() {
  const dir = mkdtempSync(path.join(tmpdir(), "traces-plugin-cli-"));
  const file = path.join(dir, "traces");
  const source = `#!/bin/sh\nprintf '%s\\n' "$@" > "$TRACES_TEST_ARGS"\n`;
  writeFileSync(file, source, { mode: 0o755 });
  return { dir, file };
}

test("setup uses the existing CLI login flow", () => {
  const fake = fakeCli();
  const argsFile = path.join(fake.dir, "args");
  const result = spawnSync(process.execPath, [path.join(scripts, "setup.js")], {
    env: { ...process.env, TRACES_CLI_PATH: fake.file, TRACES_TEST_ARGS: argsFile },
    encoding: "utf8"
  });
  assert.equal(result.status, 0);
  assert.match(readFileSync(argsFile, "utf8"), /^whoami\n/);
});

test("package points at the hosted Traces MCP", () => {
  const mcp = JSON.parse(readFileSync(path.join(root, "plugins/traces/.mcp.json"), "utf8"));
  assert.deepEqual(mcp.mcpServers.traces, {
    type: "http",
    url: "https://mcp.traces.com"
  });
});

test("Codex manifest declares the onboarding skill", () => {
  const manifest = JSON.parse(
    readFileSync(path.join(root, "plugins/traces/.codex-plugin/plugin.json"), "utf8")
  );
  assert.equal(manifest.extensions["com.openai"].onboardingSkill, "./skills/setup/SKILL.md");
});

test("Claude plugin wires hooks to bundled scripts and resolvable paths", () => {
  const pluginRoot = path.join(root, "plugins/traces");
  const manifest = JSON.parse(
    readFileSync(path.join(pluginRoot, ".claude-plugin/plugin.json"), "utf8")
  );
  assert.equal(manifest.name, "traces");

  const hooks = JSON.parse(readFileSync(path.join(pluginRoot, "hooks/hooks.json"), "utf8")).hooks;
  for (const event of ["SessionStart", "Stop", "SessionEnd"]) {
    for (const { command } of hooks[event].flatMap((entry) => entry.hooks)) {
      const script = command.match(
        /\$\{CLAUDE_PLUGIN_ROOT\}\/(scripts\/[\w-]+\.js)" claude-code$/
      )?.[1];
      assert.ok(script, `${event} hook should run a bundled script for claude-code: ${command}`);
      assert.ok(existsSync(path.join(pluginRoot, script)), `${script} should exist`);
    }
  }

  // Claude substitutes only ${CLAUDE_PLUGIN_ROOT} in Markdown; the Bash tool has no such env var.
  // Codex substitutes nothing in skills and sets no PLUGIN_ROOT for shell commands.
  for (const file of ["commands/setup.md", "skills/setup/SKILL.md", "skills/traces/SKILL.md"]) {
    const text = readFileSync(path.join(pluginRoot, file), "utf8");
    assert.doesNotMatch(text, /\$CLAUDE_PLUGIN_ROOT/, file);
    assert.doesNotMatch(text, /\$\{?PLUGIN_ROOT\}?\//, `${file} must not rely on PLUGIN_ROOT`);
  }
});

test("publish hook uses private visibility and the host transcript path", async () => {
  const fake = fakeCli();
  const argsFile = path.join(fake.dir, "publish-args");
  const stateDir = path.join(fake.dir, "state");
  const result = spawnSync(process.execPath, [path.join(scripts, "publish.js"), "codex"], {
    env: {
      ...process.env,
      TRACES_CLI_PATH: fake.file,
      TRACES_TEST_ARGS: argsFile,
      TRACES_PLUGIN_STATE_DIR: stateDir
    },
    input: JSON.stringify({ transcript_path: "/tmp/codex-session.jsonl" }),
    encoding: "utf8"
  });
  assert.equal(result.status, 0);

  // The upload runs detached. On macOS the first exec of the fresh fake CLI can take
  // about a second (security scan), so allow up to 5 s; polling keeps fast runs fast.
  for (let attempt = 0; attempt < 200 && !existsSync(argsFile); attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 25));
  }

  assert.deepEqual(readFileSync(argsFile, "utf8").trim().split("\n"), [
    "share",
    "--source-path",
    "/tmp/codex-session.jsonl",
    "--agent",
    "codex",
    "--visibility",
    "private",
    "--json"
  ]);
});

test("setup link uses the resolved marketplace containing traces", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "traces-plugin-marketplace-"));
  const marketplacePath = path.join(dir, ".agents", "plugins", "marketplace.json");
  mkdirSync(path.dirname(marketplacePath), { recursive: true });
  writeFileSync(marketplacePath, "{}");

  const responsePath = path.join(dir, "marketplaces.json");
  writeFileSync(
    responsePath,
    JSON.stringify({
      marketplaces: [{ name: "traces", path: marketplacePath, plugins: [{ name: "traces" }] }]
    })
  );

  const codex = path.join(dir, "codex");
  writeFileSync(codex, '#!/bin/sh\ncat "$TRACES_MARKETPLACES_JSON"\n', { mode: 0o755 });
  const result = spawnSync(process.execPath, [path.join(scripts, "setup-link.js")], {
    env: {
      ...process.env,
      PATH: `${dir}:${process.env.PATH}`,
      TRACES_MARKETPLACES_JSON: responsePath
    },
    encoding: "utf8"
  });

  assert.equal(result.status, 0);
  assert.equal(
    result.stdout,
    `codex://plugins/traces?marketplacePath=${encodeURIComponent(marketplacePath)}\nOpen the link in the Codex desktop app and trust the Traces hooks (or type /hooks in the Codex terminal app).\n`
  );
});

test("setup link resolves Codex marketplace roots", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "traces-plugin-marketplace-root-"));
  const marketplacePath = path.join(dir, ".agents", "plugins", "marketplace.json");
  mkdirSync(path.dirname(marketplacePath), { recursive: true });
  writeFileSync(marketplacePath, JSON.stringify({ plugins: [{ name: "traces" }] }));

  const responsePath = path.join(dir, "marketplaces.json");
  writeFileSync(responsePath, JSON.stringify({ marketplaces: [{ name: "traces", root: dir }] }));

  const codex = path.join(dir, "codex");
  writeFileSync(codex, '#!/bin/sh\ncat "$TRACES_MARKETPLACES_JSON"\n', { mode: 0o755 });
  const result = spawnSync(process.execPath, [path.join(scripts, "setup-link.js")], {
    env: {
      ...process.env,
      PATH: `${dir}:${process.env.PATH}`,
      TRACES_MARKETPLACES_JSON: responsePath
    },
    encoding: "utf8"
  });

  assert.equal(result.status, 0);
  assert.equal(
    result.stdout,
    `codex://plugins/traces?marketplacePath=${encodeURIComponent(marketplacePath)}\nOpen the link in the Codex desktop app and trust the Traces hooks (or type /hooks in the Codex terminal app).\n`
  );
});

test("setup link falls back to the current repository marketplace", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "traces-plugin-repo-"));
  const marketplacePath = path.join(dir, ".agents", "plugins", "marketplace.json");
  mkdirSync(path.dirname(marketplacePath), { recursive: true });
  writeFileSync(marketplacePath, "{}");
  spawnSync("git", ["init", "-q"], { cwd: dir });

  const codex = path.join(dir, "codex");
  writeFileSync(codex, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const result = spawnSync(process.execPath, [path.join(scripts, "setup-link.js")], {
    cwd: dir,
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}` },
    encoding: "utf8"
  });

  const resolvedMarketplacePath = path.join(
    realpathSync(dir),
    ".agents",
    "plugins",
    "marketplace.json"
  );
  assert.equal(result.status, 0);
  assert.equal(
    result.stdout,
    `codex://plugins/traces?marketplacePath=${encodeURIComponent(resolvedMarketplacePath)}\nOpen the link in the Codex desktop app and trust the Traces hooks (or type /hooks in the Codex terminal app).\n`
  );
});
