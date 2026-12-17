---
name: traces-setup
description: Set up Traces private publishing (Claude Code CLI login, or Codex hook approval plus CLI login).
---

# Set up Traces

## Claude Code

Claude Code runs the plugin's lifecycle hooks once the plugin is enabled, so there is
no hook approval step. Only download and connect the CLI, using a 300000 ms Bash timeout:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/setup.js"
```

If the user names a namespace, add `--namespace @slug` (see "Choose a namespace"
below). Skip the Codex section when running in Claude Code.

## Codex

Traces uses Codex lifecycle hooks to publish the current local session privately.
Codex never trusts plugin hooks automatically, so the user must review and trust
them once. Reinstalling or updating the plugin can reset that trust.

### Find the plugin root

Codex does not set `PLUGIN_ROOT` for shell commands. The plugin root is the
directory two levels above this `SKILL.md` file: for
`.../traces/<version>/skills/setup/SKILL.md` it is `.../traces/<version>`. Use that
absolute path wherever this skill says `<plugin root>`.

### 1. Trust the hooks

You cannot approve hooks yourself. Tell the user exactly:

> Traces needs one approval before it can publish your sessions privately. In the
> Codex terminal app, type `/hooks`, select the Traces hooks, and trust them. Then
> start a new session.

If the user is in the desktop app instead, generate the review link and present it
as a clickable link:

```bash
node "<plugin root>/scripts/setup-link.js"
```

Never hard-code a marketplace path, guess a marketplace ID, or edit hook trust
state directly. Trusting the hooks lets Codex run the plugin's `SessionStart`,
`Stop`, `Interrupt`, and `SessionEnd` commands; it does not let the plugin approve
itself.

### 2. Connect the Traces CLI

Run the setup helper with a 300000 ms timeout:

```bash
node "<plugin root>/scripts/setup.js"
```

The first run downloads the pinned Traces CLI (about 80-110 MB, checksum
verified) into `~/.traces-plugin/cli/`. It then reuses existing Traces CLI
credentials, or opens the normal browser login only when needed. Do not ask the
user to install a global CLI or modify `PATH`.

If the user names a namespace ("set up Traces for @acme"), add `--namespace @acme`.
See "Choose a namespace" below.

If they don't name one and the helper's output says `No plugin namespace is set`
while showing more than one namespace (`Member of N namespaces`), tell them their
sessions will go to their active namespace (the `Active namespace:` line), run the
helper with `--list-namespaces`, and ask whether they want to auto-share traces to
one of their other namespaces instead. Save their choice with `--namespace @slug`,
or leave it unset. Don't ask when they belong to only one namespace or one is
already saved.

### 3. Connect Traces search (optional)

To let Codex search and read traces, the user signs in to the Traces MCP:

```bash
codex mcp login traces
```

This is separate from the CLI login in step 2. Publishing works without it.

### Check that it works

After the user has had a session with trusted hooks:

```bash
tail ~/.traces-plugin/publish.log
```

A line starting `published agent=codex ... url=` means the session was uploaded
privately. `failed ... reason=` explains what went wrong.

Automatic publishing always uses private visibility.

## Choose a namespace (Claude Code and Codex)

When the user wants sessions to go to a specific namespace, run the setup helper
(`setup.js`, located as described above) with that namespace:

```bash
node "<setup.js path>" --namespace @acme
```

The user may give a display name or a different capitalization instead of the slug.
Run the helper with `--list-namespaces` to see their namespaces, pick the matching
slug, and ask the user if none or more than one could match.

The helper checks that the user belongs to `@acme`, then saves it to
`~/.traces-plugin/config.json`. Sessions go there unless the session's folder has its
own `.tracesrc` pin or a folder share rule, which keep priority. Running the helper
without arguments shows the current setting, and `--clear-namespace` removes it. Never
edit `config.json` by hand on the user's behalf; always go through the helper so the
membership check runs.
