---
name: traces
description: Use the hosted Traces MCP and publish local agent sessions privately.
---

# Traces

Use the installed `traces` MCP tools when the user asks to search, inspect, or compare
published traces, or to manage Surfaces. Some tools change data (`traces_upsert` and
the Surfaces create, update, and archive operations); confirm with the user before
using them.

## Publishing status

The plugin publishes each session privately from lifecycle hooks. To see what
happened recently:

```bash
tail ~/.traces-plugin/publish.log
```

- `published agent=... url=...`: uploaded; the URL is the private trace.
- `failed ... reason=...`: the upload failed; the reason comes from the Traces CLI.
- `skip ... reason=cli-not-installed (download started)`: first run; the CLI is
  downloading in the background and the next hook publishes.

If publishing is not connected, or hooks are not running, use the `traces-setup`
skill.

## First use in Claude Code

Claude Code runs the plugin's hooks automatically once the plugin is enabled. If
publishing is not connected, run `/traces:setup`, or run the helper directly with a
300000 ms Bash timeout:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/setup.js"
```

## First use in Codex

Follow the `traces-setup` skill: the user trusts the hooks with `/hooks`, then you
run `scripts/setup.js` from the plugin root (two levels above that skill's
`SKILL.md`; Codex does not set `PLUGIN_ROOT`).

## Privacy

Automatic lifecycle publishing is private by default. Never change the hook's
`--visibility private` flag unless the user explicitly asks for another visibility.
Do not put tokens in prompts, source files, or MCP arguments. The MCP sign-in and
the CLI login are separate and can use different accounts.
