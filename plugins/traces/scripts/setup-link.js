import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

function parseJsonOutput(stdout) {
  const text = stdout.trim();
  if (!text) return null;

  try {
    return JSON.parse(text);
  } catch {
    // Tolerate a launcher that prints informational text before the JSON payload.
    for (const marker of ["{", "["]) {
      const start = text.indexOf(marker);
      if (start === -1) continue;
      try {
        return JSON.parse(text.slice(start));
      } catch {
        // Try the next possible JSON start.
      }
    }
  }

  return null;
}

function isAbsoluteMarketplacePath(value) {
  return (
    typeof value === "string" &&
    path.isAbsolute(value) &&
    path.basename(value) === "marketplace.json"
  );
}

function isAbsolutePath(value) {
  return typeof value === "string" && path.isAbsolute(value);
}

function findMarketplacePath(value) {
  if (isAbsoluteMarketplacePath(value)) return value;
  if (Array.isArray(value)) {
    for (const item of value) {
      const result = findMarketplacePath(item);
      if (result) return result;
    }
    return null;
  }
  if (!value || typeof value !== "object") return null;

  for (const [key, child] of Object.entries(value)) {
    if (
      (key === "marketplacePath" || key === "resolvedPath" || key === "path") &&
      isAbsoluteMarketplacePath(child)
    ) {
      return child;
    }
  }

  for (const child of Object.values(value)) {
    const result = findMarketplacePath(child);
    if (result) return result;
  }
  return null;
}

function findMarketplaceRoots(value, roots = []) {
  if (Array.isArray(value)) {
    for (const item of value) findMarketplaceRoots(item, roots);
    return roots;
  }
  if (!value || typeof value !== "object") return roots;

  for (const [key, child] of Object.entries(value)) {
    if (
      (key === "root" || key === "marketplaceRoot" || key === "resolvedRoot") &&
      isAbsolutePath(child)
    ) {
      roots.push(child);
    }
    findMarketplaceRoots(child, roots);
  }
  return roots;
}

function readJsonFile(filePath) {
  try {
    return JSON.parse(readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

function marketplacePathForCandidate(candidate) {
  const directPath = findMarketplacePath(candidate);
  if (directPath && existsSync(directPath)) return path.resolve(directPath);

  for (const root of findMarketplaceRoots(candidate)) {
    const resolvedPath =
      path.basename(root) === "marketplace.json"
        ? root
        : path.join(root, ".agents", "plugins", "marketplace.json");
    if (!existsSync(resolvedPath)) continue;

    const marketplace = readJsonFile(resolvedPath);
    if (candidate?.name === "traces" || containsTracesPlugin(marketplace)) {
      return path.resolve(resolvedPath);
    }
  }
  return null;
}

function containsTracesPlugin(value) {
  if (Array.isArray(value)) return value.some(containsTracesPlugin);
  if (!value || typeof value !== "object") return false;

  if (value.name === "traces") return true;
  if (Array.isArray(value.plugins) && value.plugins.some(containsTracesPlugin)) return true;
  return Object.values(value).some(containsTracesPlugin);
}

function marketplacePathFromCodex() {
  const result = spawnSync("codex", ["plugin", "marketplace", "list", "--json"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"]
  });
  if (result.error || result.status !== 0) return null;

  const payload = parseJsonOutput(result.stdout);
  if (!payload) return null;

  const candidates = Array.isArray(payload)
    ? payload
    : Array.isArray(payload.marketplaces)
      ? payload.marketplaces
      : [payload];

  for (const candidate of candidates) {
    const marketplacePath = marketplacePathForCandidate(candidate);
    if (marketplacePath) return path.resolve(marketplacePath);
  }
  return null;
}

function marketplacePathFromRepo() {
  const result = spawnSync("git", ["rev-parse", "--show-toplevel"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"]
  });
  if (result.error || result.status !== 0) return null;

  const repositoryRoot = result.stdout.trim();
  if (!repositoryRoot) return null;
  return path.join(path.resolve(repositoryRoot), ".agents", "plugins", "marketplace.json");
}

const marketplacePath = marketplacePathFromCodex() ?? marketplacePathFromRepo();
if (!marketplacePath) {
  console.error(
    "Could not locate the Traces marketplace. Run this from a repository containing .agents/plugins/marketplace.json."
  );
  process.exit(1);
}

if (!existsSync(marketplacePath)) {
  console.error(`Marketplace file does not exist: ${marketplacePath}`);
  process.exit(1);
}

const encodedPath = encodeURIComponent(marketplacePath);
console.log(`codex://plugins/traces?marketplacePath=${encodedPath}`);
console.log(
  "Open the link in the Codex desktop app and trust the Traces hooks (or type /hooks in the Codex terminal app)."
);
