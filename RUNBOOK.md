# Traces Codex plugin runbook

Operational guide for installing, verifying, debugging, updating, and releasing the
Traces plugin for Codex (CLI and ChatGPT desktop app). Claude Code notes are in
`README.md`.

Steps marked **(verified)** were run against Codex CLI 0.167.2 on macOS arm64.
Steps marked **(unverified)** still need a check on a real install.

## 1. What the plugin does

| Piece | File | Behavior |
|---|---|---|
| Manifest | `plugins/traces/.codex-plugin/plugin.json` | Declares skills, MCP, inline hooks, onboarding skill |
| Hosted MCP | `plugins/traces/.mcp.json` | `traces` → `https://mcp.traces.com` (OAuth) |
| Traces CLI | `plugins/traces/cli-version.json` | Pinned release, downloaded and SHA-256 verified on first use into `~/.traces-plugin/cli/`; never looked up on `PATH` |
| `SessionStart` hook | `scripts/session-start.js codex` | Runs `traces whoami`; prints a reminder when not logged in |
| `Stop`, `Interrupt`, `SessionEnd` hooks | `scripts/publish.js codex` | Runs `traces share --source-path <transcript_path> --agent codex --visibility private --json` detached |
| Onboarding skill | `skills/setup/SKILL.md` | Generates the hook trust link, then runs CLI login |
| Trust link helper | `scripts/setup-link.js` | Prints `codex://plugins/traces?marketplacePath=<encoded path>` |

Publishing never blocks the agent. Each attempt is logged to
`~/.traces-plugin/publish.log` (override with `TRACES_PLUGIN_STATE_DIR`).

Users install from the public repo
[`traces-sh/traces-plugin`](https://github.com/traces-sh/traces-plugin), which holds
the contents of `codex-plugin/` from the monorepo (the monorepo is private). Edit the
plugin in the monorepo, then publish (section 8).

| Catalog | Plugin path | Use |
|---|---|---|
| `traces-sh/traces-plugin` `.agents/plugins/marketplace.json` (= `codex-plugin/...`) | `./plugins/traces` | Public install |
| `<monorepo>/.agents/plugins/marketplace.json` | `./codex-plugin/plugins/traces` | Team testing from the monorepo (needs repo access) |

## 2. Prerequisites

- macOS (arm64 or x64), Linux (x64 or arm64), or Windows x64. Other platforms need
  `TRACES_CLI_PATH`.
- Network access to `github.com` on first use, to download the pinned CLI (about 80–110 MB).
- Node.js 18+ on `PATH` (every hook runs `node`).
- Codex CLI and/or the ChatGPT desktop app with Plugins. `codex` on `PATH` lets
  `setup-link.js` resolve the marketplace.
- A Traces account. The CLI login (publishing) and MCP OAuth (browsing) are separate.

## 3. Install for local development (verified)

From a checkout of the monorepo (or a worktree):

```bash
codex plugin marketplace add /absolute/path/to/traces          # repo root, not codex-plugin/
codex plugin marketplace list --json                           # shows name "traces" and its root
codex plugin list --available --json                           # traces@traces, version, ON_INSTALL
codex plugin add traces@traces
```

Expected results:

- `Installed plugin root: ~/.codex/plugins/cache/traces/traces/<version>`
- `~/.codex/config.toml` gains:

  ```toml
  [marketplaces.traces]
  source_type = "local"
  source = "/absolute/path/to/traces"

  [plugins."traces@traces"]
  enabled = true
  ```

- `codex mcp list` shows `traces  https://mcp.traces.com  ...  Not logged in`.

The cache is a **copy** of the plugin folder. After editing plugin files, reinstall
(`codex plugin remove traces@traces && codex plugin add traces@traces`) so Codex
picks up the change.

### From GitHub

```bash
codex plugin marketplace add traces-sh/traces-plugin
codex plugin add traces@traces
codex plugin marketplace upgrade        # refresh the Git snapshot later
```

Test it as a new user would, without touching your own Codex config:

```bash
H=$(mktemp -d)
CODEX_HOME="$H" codex plugin marketplace add traces-sh/traces-plugin
CODEX_HOME="$H" codex plugin add traces@traces
rm -rf "$H"
```

### Desktop app (unverified)

The desktop app has no way to add a Git marketplace for individual users, so run
`codex plugin marketplace add traces-sh/traces-plugin` first. Then restart the
ChatGPT desktop app, open **Plugins**, pick the `Traces` marketplace, install
`traces`, and start a new chat. (Workspace admins can import the marketplace from
its GitHub URL in workspace settings; whether hooks deploy that way is unverified.) On macOS you can open a local marketplace
directly:

```bash
open "codex://plugins/?marketplacePath=/absolute/path/to/traces/.agents/plugins/marketplace.json"
```

## 4. Onboarding

Run all three once per machine.

### 4a. Trust the hooks (required)

Codex does not run plugin hooks until the user approves them, and reinstalling the
plugin resets the approval (verified 2026-12-09).

Primary path (verified): run `codex`, type `/hooks`, trust the Traces hooks, and
start a new session.

Desktop app alternative:

```bash
node ~/.codex/plugins/cache/traces/traces/<version>/scripts/setup-link.js
```

Open the printed `codex://plugins/traces?marketplacePath=...` link. It opens the
plugin page; **Hooks → Manage in settings** is the review screen. On 2026-12-07 that
screen hung on "Loading hooks…" (the app never requested the hook list), so prefer
`/hooks`. The helper resolves the path from `codex plugin marketplace list --json`
and falls back to `$(git rev-parse --show-toplevel)/.agents/plugins/marketplace.json`.

Never edit hook trust state by hand or hard-code a machine-specific path.

### 4b. Connect the CLI (required for publishing)

```bash
node ~/.codex/plugins/cache/traces/traces/<version>/scripts/setup.js
```

This reuses existing credentials (`traces whoami`) or opens the browser login.
`TRACES_API_KEY` also works.

To send sessions to one namespace, add `--namespace @slug`. Setup checks membership
with `traces namespace list`, then writes `~/.traces-plugin/config.json`.
`--clear-namespace` removes it, and no arguments prints the current setting. At
upload time `share.js` passes `@slug` to `traces share` only when the session's
folder (the hook's `cwd`) has no folder share rule (`traces share config`) and no
`.tracesrc` pin. If the setting can't be applied (unreadable config, no `cwd`), the
upload is skipped with `failed ... code=NAMESPACE_CONFIG`, never sent elsewhere.

### 4c. Log in to the hosted MCP (required for browsing)

```bash
codex mcp login traces
codex mcp list                    # Auth column should no longer say "Not logged in"
```

Without this, Codex logs an `AuthRequired` error for `traces` at the start
of every session. The session still works.

## 5. Verify an install

| Check | Command | Expected |
|---|---|---|
| Plugin installed | `codex plugin list --json` | `traces@traces` installed and enabled |
| CLI downloaded | `~/.traces-plugin/cli/*/*/traces --version` | Matches `version` in `cli-version.json` |
| CLI login | `.../traces whoami` | `Logged in as: <user>` |
| MCP login | `codex mcp list` | `traces` logged in |
| Hooks fire | Run a session, then `tail ~/.traces-plugin/publish.log` | `started agent=codex pid=... source=...` |
| Trace uploaded | Same log, a few seconds later | `published agent=codex trace=... visibility=private namespace=@... url=...` |

`publish.log` line types:

| Line | Meaning |
|---|---|
| `started agent=... source=...` | Hook fired and started an upload |
| `published ... url=...` | Upload finished; the URL is the private trace |
| `failed ... code=... reason=...` | The CLI rejected the upload (e.g. not logged in) |
| `failed ... exit=... reason=...` | The CLI crashed or printed no result |
| `failed ... code=NAMESPACE_CONFIG reason=...` | A plugin namespace is set but couldn't be applied, so the upload was skipped (see 4b) |
| `skip ... reason=cli-not-installed (download started)` | First run; CLI downloading |
| `skip ... reason=sharing-off folder=...` | A folder share rule (`traces share config`) of `off` covers the session; nothing uploaded |
| `cli-install started / done / failed` | Background CLI download |

## 6. Dry-run the hooks without uploading

A stub CLI records what the hooks would run. Use it after any hook change.

```bash
T=$(mktemp -d)
printf '#!/bin/sh\necho "$@" >> %s/calls\n[ "$1" = whoami ] && exit 1\nexit 0\n' "$T" > "$T/stub"
chmod +x "$T/stub"

cd codex-plugin/plugins/traces
export TRACES_CLI_PATH="$T/stub" TRACES_PLUGIN_STATE_DIR="$T/state"
node scripts/session-start.js codex                                   # prints the not-connected reminder
echo '{"transcript_path":"/tmp/x.jsonl"}' | node scripts/publish.js codex
echo '{}' | node scripts/publish.js codex                             # logs reason=no-transcript-path
cat "$T/calls" "$T/state/publish.log"
rm -rf "$T"
```

End to end (after hooks are trusted), run a session with the same environment:

```bash
TRACES_CLI_PATH="$T/stub" TRACES_PLUGIN_STATE_DIR="$T/state" \
  codex exec --skip-git-repo-check "Reply with just: ok"
```

Before trust, this run produces no stub calls (verified), which confirms Codex does
not run untrusted hooks.

## 7. The CLI download and how to update it

The plugin ships no binaries. `plugins/traces/cli-version.json` pins a CLI release
from `market-dot-dev/traces-binaries` (published by `.github/workflows/release-cli.yml`)
with a SHA-256 per target: darwin-arm64, darwin-x64, linux-arm64, linux-x64,
windows-x64.

How a machine gets the CLI (`scripts/cli.js`):

1. `TRACES_CLI_PATH` if set, else a binary staged in `plugins/traces/bin/<target>/`
   (development), else the cache at `~/.traces-plugin/cli/<version>/<target>/`.
2. If none exists, `setup.js` downloads it in the foreground. A hook instead starts
   `install-cli.js` in the background (one at a time, via `cli/install.lock`) and
   skips that publish; the next hook publishes the full transcript.
3. The download is verified against the pinned SHA-256 and renamed into place
   atomically. Older cached versions are removed.

Verified on macOS arm64 (2026-12-09): `setup.js` downloaded and verified v0.6.49 in
about 20 s; both hooks returned in about 110 ms while the download ran in the
background, and two concurrent hooks produced a single download.

To move to a new CLI release:

```bash
cd codex-plugin
npm run pin:cli -- v0.6.50            # or: node scripts/pin-cli.js v0.6.50
node scripts/validate-package.js
S=$(mktemp -d)                        # fresh cache, real download
env -u TRACES_CLI_PATH TRACES_PLUGIN_STATE_DIR="$S" node plugins/traces/scripts/setup.js
"$S"/cli/*/*/traces share --help | grep -E -- '--source-path|--agent|--visibility|--json'
rm -rf "$S"
```

The last check confirms the CLI still accepts every flag `publish.js` passes. Then
cut a plugin release (section 8); users download the new CLI on next use.

## 8. Release a plugin version

1. Bump the version in every manifest and catalog (keep them identical):
   - `codex-plugin/package.json`
   - `codex-plugin/plugins/traces/.codex-plugin/plugin.json`
   - `codex-plugin/plugins/traces/.claude-plugin/plugin.json`
   - `codex-plugin/.agents/plugins/marketplace.json`
   - `codex-plugin/.claude-plugin/marketplace.json`
   - `.agents/plugins/marketplace.json` (monorepo root)
   - `.claude-plugin/marketplace.json` (monorepo root)
2. Run the checks from `codex-plugin/`:

   ```bash
   node --test
   node scripts/validate-package.js
   claude plugin validate plugins/traces     # shared files must also pass for Claude
   ```

3. Reinstall locally (section 3), redo the section 5 checks, and run one real session.
4. Merge to `main` in the monorepo. That's all: the `publish` job in
   `.github/workflows/codex-plugin.yml` runs after the plugin tests pass and copies
   `codex-plugin/` into `traces-sh/traces-plugin` as one commit (no monorepo
   history). It pushes with the `TRACES_PLUGIN_DEPLOY_KEY` secret, a deploy key
   with write access to `traces-sh/traces-plugin` only. Check the run in the
   monorepo's Actions tab; a run with no plugin changes logs "already up to date".

   To publish by hand (for example if the job failed), run from an up-to-date `main`
   with push access to `traces-sh/traces-plugin`:

   ```bash
   codex-plugin/scripts/publish-marketplace.sh
   ```

   To rotate the deploy key: generate a new ed25519 key, add the public half as a
   write deploy key on `traces-sh/traces-plugin`, replace the
   `TRACES_PLUGIN_DEPLOY_KEY` secret in `market-dot-dev/traces` with the private
   half, then delete the old deploy key.
5. Users refresh with `codex plugin marketplace upgrade` / `claude plugin marketplace
   update`, or a reinstall.

## 9. Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| No traces appear and `publish.log` is empty | Hooks not trusted, or session started before trust | Do 4a, then start a new chat |
| `publish.log`: `reason=cli-not-installed (download started)` | First run before setup | Expected once; check for `cli-install done` next |
| `publish.log`: `cli-install failed ... HTTP` or `Checksum mismatch` | No network, proxy, or a bad pin | Run `setup.js` to see the error; re-run `npm run pin:cli -- <tag>` if the pin is wrong |
| `publish.log`: `does not publish a CLI for <target>` | Unsupported platform (e.g. Windows arm64) | Set `TRACES_CLI_PATH` to a Traces CLI |
| `publish.log`: `reason=no-transcript-path` | Hook input had no `transcript_path` | Capture the hook payload (see open items) |
| `publish.log` says `started` but no trace | CLI not logged in, folder rule `off`, or share error | Run `traces whoami`, `traces share status`, or rerun the logged `share` command by hand |
| "Traces publishing is not connected" reminder | CLI not logged in | Do 4b |
| `AuthRequired ... Traces MCP` at session start | MCP OAuth not done | Do 4c |
| `setup-link.js`: "Could not locate the Traces marketplace" | Marketplace not added and not inside the repo | `codex plugin marketplace add <repo root>` |
| `failed ... code=UPLOAD_FAILED reason=This trace was published to a different namespace` | The session was first published to another namespace, then the CLI's active namespace changed | Switch back (`traces namespace use <slug>`) or transfer the trace; later turns of that session keep failing until then (seen 2026-12-09) |
| Plugin edits have no effect | Codex runs the cached copy | Reinstall (section 3) |
| `hook: SessionStart Failed` / `hook: Stop Failed` after a reinstall or update | Reinstalling reset hook trust (verified 2026-12-09); Codex reports skipped hooks as Failed | Trust again with `/hooks`. Confirm the cause first with `codex exec --dangerously-bypass-hook-trust ...` and a stub CLI (section 6) |
| `npm test` fails with `_socket_fw_wrap` | Local shell function wrapping npm | Run `node --test` directly |

## 10. Uninstall (verified)

```bash
codex plugin remove traces@traces
codex plugin marketplace remove traces
```

This removes both `config.toml` blocks and the cached plugin. Codex may leave an
empty `~/.codex/plugins/cache/traces/` folder. `~/.traces-plugin/` (logs) and the
CLI's own credentials are not touched.

## 11. Open items

- The CLI download is verified on macOS arm64 only; Linux and Windows still need a run.
- Check whether a normal plugin version upgrade (not just remove + add) resets hook trust.
- Decide whether `Stop` should publish every turn or only `SessionEnd`/`Interrupt`.

Resolved (2026-12-07 to 12-09):

- Codex passes `transcript_path` (the rollout `.jsonl`) to `Stop`; verified.
- Several `share` runs for one session produce one trace; verified.
- Codex does not substitute `${PLUGIN_ROOT}` in skills and sets no `PLUGIN_ROOT` for
  shell commands. Skills locate scripts relative to their own `SKILL.md` instead.
- The MCP is not read-only (`traces:read surfaces:write`); docs updated.
