---
description: Download and connect the Traces CLI so sessions publish privately
argument-hint: "[@namespace]"
allowed-tools: Bash(node:*)
---

# Set up Traces publishing

Run the bundled setup helper from the installed plugin root. Use a Bash timeout of
300000 ms because the first run downloads the CLI (about 80-110 MB) and may wait
for the browser login to finish:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/setup.js"
```

Arguments: `$ARGUMENTS`. If they name a namespace (for example `@acme`), run the
helper with `--namespace @acme` to save it as the plugin's namespace; to remove a
saved one, use `--clear-namespace`. The helper checks that the user belongs to the
namespace before saving it. Sessions then go to that namespace, except in folders
with their own `.tracesrc` pin or folder share rule.

The helper reuses existing Traces CLI credentials when present. If the user is not
logged in, it starts the interactive browser login. Do not install a global CLI or add
anything to `PATH`.

Claude Code runs the plugin's lifecycle hooks as soon as the plugin is enabled; no
separate hook approval is needed. After setup, the next `Stop` or `SessionEnd` hook
publishes the current session with private visibility.
