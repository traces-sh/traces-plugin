// The plugin's own default namespace, saved by `setup.js --namespace`. It fills in
// only where the CLI would otherwise fall back to the active namespace: folder share
// rules and project .tracesrc pins keep priority, and a folder rule of "off" stays off.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { stateDir } from "./cli.js";

// Same slug rule the CLI applies to share-rule input.
const SLUG = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;

export function normalizeNamespace(value) {
  if (typeof value !== "string") return null;
  const slug = value.trim().replace(/^@/, "");
  return SLUG.test(slug) ? slug : null;
}

export function configPath(env = process.env) {
  return path.join(stateDir(env), "config.json");
}

// Returns the configured slug without "@", or null when none is set. A malformed file
// throws: guessing would publish sessions somewhere the user did not choose.
export function loadConfiguredNamespace(env = process.env) {
  const file = configPath(env);
  if (!existsSync(file)) return null;
  let config;
  try {
    config = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`Cannot read ${file}: ${error.message}`);
  }
  if (config?.namespace === undefined || config.namespace === null) return null;
  const slug = normalizeNamespace(config.namespace);
  if (!slug) throw new Error(`Invalid namespace in ${file}: ${JSON.stringify(config.namespace)}`);
  return slug;
}

export function saveConfiguredNamespace(slug, env = process.env) {
  const file = configPath(env);
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  // Write then rename so a hook never reads a half-written file.
  const partial = `${file}.${process.pid}.tmp`;
  writeFileSync(partial, `${JSON.stringify({ namespace: `@${slug}` }, null, 2)}\n`, {
    mode: 0o600
  });
  renameSync(partial, file);
  return file;
}

export function clearConfiguredNamespace(env = process.env) {
  rmSync(configPath(env), { force: true });
}

function nearestAncestor(directory, find) {
  let current = path.resolve(directory);
  while (true) {
    const found = find(current);
    if (found !== undefined) return found;
    const parent = path.dirname(current);
    if (parent === current) return undefined;
    current = parent;
  }
}

// Mirrors the CLI: only the nearest .tracesrc counts, and only if it names a namespace.
export function findProjectPin(directory) {
  const file = nearestAncestor(directory, (dir) => {
    const candidate = path.join(dir, ".tracesrc");
    return existsSync(candidate) ? candidate : undefined;
  });
  if (!file) return null;
  const namesNamespace = readFileSync(file, "utf8")
    .split("\n")
    .some((line) => /^\s*namespace\s*=\s*\S/.test(line));
  return namesNamespace ? file : null;
}

// Nearest folder share rule (from `traces share config`) covering the directory.
export function findShareRule(rules, directory) {
  const byPath = new Map(
    Object.entries(rules ?? {}).map(([key, rule]) => [path.resolve(key), rule])
  );
  return nearestAncestor(directory, (dir) =>
    byPath.has(dir) ? { path: dir, rule: byPath.get(dir) } : undefined
  );
}

// Decide what `traces share` should be told. `target` is "@slug" to pass, or null to
// let the CLI resolve the destination itself.
export function chooseShareTarget({ configured, cwd, shareRules, projectPin = findProjectPin }) {
  if (!configured) return { target: null, reason: "no plugin namespace" };
  if (findShareRule(shareRules, cwd)) return { target: null, reason: "folder share rule" };
  if (projectPin(cwd)) return { target: null, reason: "project .tracesrc" };
  return { target: `@${configured}`, reason: "plugin namespace" };
}
