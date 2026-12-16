import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const shareScript = path.join(root, "plugins/traces/scripts/share.js");

// Runs share.js against a fake CLI that prints `output` and exits with `exitCode`.
function runShare(t, output, exitCode = 0, stream = "stdout") {
  const dir = mkdtempSync(path.join(tmpdir(), "traces-plugin-share-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cli = path.join(dir, "traces");
  const redirect = stream === "stderr" ? " >&2" : "";
  const body = output.map((line) => `printf '%s\\n' '${line}'${redirect}`).join("\n");
  writeFileSync(cli, `#!/bin/sh\n${body}\nexit ${exitCode}\n`, { mode: 0o755 });

  const result = spawnSync(process.execPath, [shareScript, "codex", "/tmp/session.jsonl"], {
    env: { ...process.env, TRACES_CLI_PATH: cli, TRACES_PLUGIN_STATE_DIR: dir },
    encoding: "utf8"
  });
  assert.equal(result.status, 0, "share.js must never fail");
  return readFileSync(path.join(dir, "publish.log"), "utf8");
}

test("a successful share logs the trace URL", (t) => {
  const subagentLink = JSON.stringify({
    type: "subagent",
    sharedUrl: "https://traces.com/s/child"
  });
  const payload = JSON.stringify({
    ok: true,
    data: {
      traceId: "t1",
      sharedUrl: "https://traces.com/s/abc",
      visibility: "private",
      namespaceSlug: "traces"
    }
  });
  const logText = runShare(t, [subagentLink, payload]);
  assert.match(
    logText,
    /published agent=codex trace=t1 visibility=private namespace=@traces url=https:\/\/traces\.com\/s\/abc/
  );
});

test("a folder rule of off logs a skip, not a publish", (t) => {
  // What the CLI prints when a folder share rule turns sharing off.
  const payload = JSON.stringify({
    ok: true,
    data: { skipped: true, reason: "off", matchedPath: "/Users/me/secret" }
  });
  const logText = runShare(t, [payload]);
  assert.match(
    logText,
    /skip agent=codex reason=sharing-off folder=\/Users\/me\/secret source=\/tmp\/session\.jsonl/
  );
  assert.doesNotMatch(logText, /published/);
});

test("a share error logs the CLI's code and message", (t) => {
  // The real CLI writes error payloads to stderr.
  const payload = JSON.stringify({
    ok: false,
    error: { code: "UPLOAD_FAILED", message: "This trace was published to a different namespace." }
  });
  const logText = runShare(t, [payload], 1, "stderr");
  assert.match(
    logText,
    /failed agent=codex code=UPLOAD_FAILED reason=This trace was published to a different namespace\. source=\/tmp\/session\.jsonl/
  );
});

test("a CLI crash without JSON still leaves a reason", (t) => {
  const logText = runShare(t, ["Segmentation fault"], 139);
  assert.match(
    logText,
    /failed agent=codex exit=139 reason=no JSON output source=\/tmp\/session\.jsonl/
  );
});
