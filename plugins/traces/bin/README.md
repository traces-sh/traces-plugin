# Local CLI override (development only)

The plugin does not ship a Traces CLI. On first use it downloads the release pinned in
`../cli-version.json` from `market-dot-dev/traces-binaries`, verifies its SHA-256, and
caches it under `~/.traces-plugin/cli/<version>/<platform>-<arch>/`.

Resolution order (`scripts/cli.js`):

1. `TRACES_CLI_PATH`, if set
2. A binary staged here, such as `bin/darwin-arm64/traces` (see `npm run stage:cli`)
3. The verified download cache

Staged binaries are git-ignored. Never commit them; `npm run validate` fails if a
tracked binary is present.
