// Runs one `traces share` and records its outcome. publish.js starts this detached,
// so the hook returns immediately while the upload runs.
import { runCli } from "./cli.js";
import { log } from "./log.js";
import { chooseShareTarget, loadConfiguredNamespace } from "./namespace.js";

const [agent = "unknown", sourcePath, cwd] = process.argv.slice(2);

function readShareRules() {
  const result = runCli(["share", "config"], { timeout: 10_000 });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`traces share config exited ${result.status}`);
  }
  return JSON.parse(result.stdout).rules ?? {};
}

// Returns the namespace argument for `traces share` ("@slug" or null). Throws when a
// plugin namespace is configured but can't be applied safely: publishing to the active
// namespace instead could put the session somewhere the user didn't choose.
function shareTarget() {
  const configured = loadConfiguredNamespace();
  if (!configured) return null;
  if (!cwd) throw new Error("hook input had no cwd, so project pins can't be checked");
  return chooseShareTarget({ configured, cwd, shareRules: readShareRules() }).target;
}

// The final stdout line is the share payload; earlier JSON lines can be subagent links.
function sharePayload(stdout) {
  const lines = (stdout ?? "").trim().split("\n").reverse();
  for (const line of lines) {
    try {
      const payload = JSON.parse(line);
      if (typeof payload?.ok === "boolean") return payload;
    } catch {
      // Not JSON; keep looking.
    }
  }
  return null;
}

function main() {
  let target;
  try {
    target = shareTarget();
  } catch (error) {
    log(`failed agent=${agent} code=NAMESPACE_CONFIG reason=${error.message} source=${sourcePath}`);
    return;
  }

  const args = [
    "share",
    ...(target ? [target] : []),
    "--source-path",
    sourcePath,
    "--agent",
    agent,
    "--visibility",
    "private",
    "--json"
  ];
  let result;
  try {
    result = runCli(args, { timeout: 120_000 });
  } catch (error) {
    log(`failed agent=${agent} reason=${error.message} source=${sourcePath}`);
    return;
  }

  // Success payloads go to stdout; error payloads go to stderr.
  const payload = sharePayload(result.stdout) ?? sharePayload(result.stderr);
  if (payload?.ok && payload.data?.skipped) {
    // A folder rule of "off" covers this session: the CLI succeeds without uploading.
    const folder = payload.data.matchedPath ? ` folder=${payload.data.matchedPath}` : "";
    log(`skip agent=${agent} reason=sharing-off${folder} source=${sourcePath}`);
  } else if (payload?.ok) {
    const { traceId, visibility, namespaceSlug, sharedUrl } = payload.data ?? {};
    const namespace = namespaceSlug ? ` namespace=@${namespaceSlug}` : "";
    log(
      `published agent=${agent} trace=${traceId} visibility=${visibility}${namespace} url=${sharedUrl}`
    );
  } else if (payload) {
    log(
      `failed agent=${agent} code=${payload.error?.code} reason=${payload.error?.message} source=${sourcePath}`
    );
  } else {
    const detail = (result.stderr ?? "").trim().split("\n").pop() || "no JSON output";
    const exit = result.signal ? `signal=${result.signal}` : `exit=${result.status}`;
    log(`failed agent=${agent} ${exit} reason=${detail} source=${sourcePath}`);
  }
}

main();
