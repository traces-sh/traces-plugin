# Traces desktop plugin

A thin wrapper for desktop coding agents:

- connects the agent to the hosted Traces MCP at `https://mcp.traces.com`;
- downloads a pinned, checksum-verified Traces CLI on first use (no global install);
- prompts for CLI login on first use; and
- publishes the local transcript privately from lifecycle hooks.

This repository contains one plugin source with Claude Code and Codex manifests plus
marketplace catalogs for both clients.

## Status

Working end to end in Codex and Claude Code on macOS arm64. The ship plan is in
`docs/projects/codex-plugin-ship.md` (monorepo). For Codex install, onboarding,
verification, troubleshooting, CLI updates, and releases, see
[`RUNBOOK.md`](./RUNBOOK.md).

## How the CLI gets installed

The plugin ships no binaries. `plugins/traces/cli-version.json` pins a release from
[`market-dot-dev/traces-binaries`](https://github.com/market-dot-dev/traces-binaries)
with a SHA-256 for each supported target (darwin-arm64, darwin-x64, linux-arm64,
linux-x64, windows-x64).

- The setup command downloads the binary for the current machine, verifies the
  checksum, and caches it in `~/.traces-plugin/cli/<version>/<target>/`.
- If a hook runs before setup, it starts the same download in the background and
  skips that publish. Hooks never wait on the network.
- A new pin downloads the new version on next use and removes older cached versions.

Update the pin to a new CLI release:

```bash
npm run pin:cli -- v0.6.49
```

## Development

Use a local CLI binary instead of the download:

```bash
TRACES_CLI_PATH=/path/to/traces node plugins/traces/scripts/setup.js
TRACES_CLI_PATH=/path/to/traces node plugins/traces/scripts/publish.js claude-code < hook.json
```

Or stage one under `plugins/traces/bin/<target>/` (git-ignored):

```bash
TRACES_CLI_BIN=/path/to/traces npm run stage:cli
```

Validate the package and run tests:

```bash
npm test
npm run validate
```

## Install from this marketplace

The public marketplace is
[`traces-sh/traces-plugin`](https://github.com/traces-sh/traces-plugin). Its contents
are published from `codex-plugin/` in the Traces monorepo; make changes there.

### Claude Code

```bash
claude plugin marketplace add traces-sh/traces-plugin
claude plugin install traces@traces
```

For local development, load the plugin in place without installing it:

```bash
claude plugin validate plugins/traces
claude --plugin-dir plugins/traces
```

Claude Code loads plugins when a session starts. A session that was already running
when you installed doesn't have `/traces:setup` or the other `/traces:` commands, and
its hooks don't publish it. Start a new session after installing. If you, or an agent,
installed the plugin from inside a session, tell the user to start a new one before
running any `/traces:` command.

Claude Code runs the plugin hooks as soon as the plugin is enabled, so there is no
trust step. In the new session, run `/traces:setup @my-org` once to download and connect the CLI and choose the
namespace sessions go to (leave out the namespace to use the CLI's active one). `SessionStart`
reminds you when it is not connected. `Stop` and `SessionEnd` publish the session's
`transcript_path` privately in the background, and failures go to
`~/.traces-plugin/publish.log`.

### Codex

```bash
codex plugin marketplace add traces-sh/traces-plugin
codex plugin add traces@traces
```

The `marketplace add` command is required: the ChatGPT desktop app can't add a
Git marketplace by itself. After it runs, you can install with `codex plugin add`
or, in the desktop app, open **Plugins**, select the `Traces` marketplace, and
install `traces`. Start a new Codex chat afterward: a chat that was already open
when you installed doesn't load the plugin's skills or hooks.

For local testing, add a checkout as a local marketplace (this folder, or the monorepo
root):

```bash
codex plugin marketplace add /absolute/path/to/checkout
codex plugin list --available --json
```

After installation, Codex runs the packaged onboarding skill (`traces-setup`):

1. The user trusts the hooks: `/hooks` in the Codex terminal app. In the desktop app,
   the skill generates a `codex://plugins/traces?marketplacePath=...` review link
   instead. Reinstalling or updating the plugin can reset this trust.
2. The skill runs `scripts/setup.js`, which downloads the pinned CLI and logs in.
   `setup.js --namespace @slug` also saves a default namespace to
   `~/.traces-plugin/config.json` after checking membership. Folder share rules and
   project `.tracesrc` pins still win over it (`scripts/namespace.js`).
3. Optional: `codex mcp login traces` to let Codex search traces.

Hooks never run `traces login` automatically, so a background hook cannot
unexpectedly open a browser. Each upload's result (trace URL or error) is logged to
`~/.traces-plugin/publish.log`.

If you previously added the MCP by hand (`codex mcp add traces ...` or
`claude mcp add ... traces ...`), remove it after installing the plugin so the
server isn't configured twice.

## Authentication and privacy

The MCP connection (`traces`) uses the host's OAuth flow with the
`traces:read surfaces:write` scopes: it can read traces and create or update
Surfaces. CLI publishing uses the CLI's own stored credentials (or
`TRACES_API_KEY`) and is separate from MCP authentication; the two can be different
accounts. Automatic publishing always passes `--visibility private` and goes to the
CLI's active namespace (`traces whoami` shows it).

The plugin does not copy or manage `traces.db`; the Traces CLI resolves the user's
existing local database and credential locations.

## Repository layout

```text
.agents/plugins/marketplace.json       Codex marketplace catalog
.claude-plugin/marketplace.json        Claude Code marketplace catalog
plugins/traces/
├── .claude-plugin/plugin.json         Claude manifest
├── .codex-plugin/plugin.json          Codex manifest
├── .mcp.json                          Hosted MCP connection
├── bin/                               Optional local CLI override (git-ignored)
├── cli-version.json                   Pinned CLI release + SHA-256 per target
├── commands/setup.md                  Claude setup command
├── hooks/                             Claude and Codex hook configs
├── scripts/                           Login, publishing, and packaging helpers
└── skills/traces/SKILL.md             Agent-facing usage guidance
```
