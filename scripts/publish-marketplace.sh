#!/bin/sh
# Publish codex-plugin/ (as committed at HEAD) to the public marketplace repo as one
# commit. Only the folder's current contents are copied, never monorepo history.
# CI runs this on every push to main that touches the plugin (codex-plugin.yml).
# Manual use, from the monorepo on main: codex-plugin/scripts/publish-marketplace.sh
set -eu

REPO="${TRACES_PLUGIN_REPO:-traces-sh/traces-plugin}"
# CI pushes over SSH with a deploy key; locally the HTTPS remote uses your GitHub login.
REMOTE="${TRACES_PLUGIN_REMOTE:-https://github.com/$REPO.git}"
ROOT="$(git rev-parse --show-toplevel)"
SHA="$(git -C "$ROOT" rev-parse --short HEAD)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

git clone -q "$REMOTE" "$WORK/repo"
git -C "$WORK/repo" checkout -q -B main

# Replace everything except .git with the committed plugin folder.
find "$WORK/repo" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
git -C "$ROOT" archive HEAD codex-plugin | tar -x -C "$WORK"
cp -R "$WORK/codex-plugin/." "$WORK/repo/"

cd "$WORK/repo"
git add -A
if git diff --cached --quiet; then
  echo "$REPO is already up to date with market-dot-dev/traces@$SHA"
  exit 0
fi
git commit -q -m "Publish Traces plugin from market-dot-dev/traces@$SHA"
git push -q origin main
echo "Published market-dot-dev/traces@$SHA to $REMOTE"
