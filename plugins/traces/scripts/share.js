// Runs one `traces share` and records its outcome. publish.js starts this detached,
// so the hook returns immediately while the upload runs.
import { runCli } from "./cli.js";
import { log } from "./log.js";

const [agent = "unknown", sourcePath] = process.argv.slice(2);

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
  const args = [
    "share",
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
  if (payload?.ok) {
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
