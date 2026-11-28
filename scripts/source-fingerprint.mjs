// Fingerprint over every source file that goes into the production images (ES-ADR-016).
//
// The build shows it in More → Status → App, and scripts/deploy.mjs computes the same value
// from the commit it deploys. Portainer CE builds from a clone without .git and passes no
// build number, so this is how a deploy can confirm that exactly this source is live.

import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

/** Paths that are built into the images (app-backend/Dockerfile, tracker-backend/Dockerfile). */
export const FINGERPRINT_PATHS = [
  "package.json",
  "package-lock.json",
  "docker-compose.yml",
  "src",
  "scripts",
  "api",
  "db",
  "app-backend",
  "tracker-backend",
];

/** Never part of the fingerprint, even if present in a directory. */
const SKIP = new Set(["node_modules", ".DS_Store"]);

/**
 * @param {Array<{ path: string, content: Buffer | string }>} files paths relative to the repo root
 * @returns {string} 12 hex characters
 */
export function fingerprint(files) {
  const hash = createHash("sha256");
  for (const file of [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))) {
    hash.update(file.path);
    hash.update("\0");
    hash.update(file.content);
    hash.update("\0");
  }
  return hash.digest("hex").slice(0, 12);
}

/**
 * Reads FINGERPRINT_PATHS below `root` from disk (inside the Docker build, where only the
 * repository's files are present).
 * @param {string} root
 */
export function filesOnDisk(root) {
  /** @type {Array<{ path: string, content: Buffer }>} */
  const files = [];
  const walk = (full) => {
    let stats;
    try {
      stats = statSync(full);
    } catch {
      return; // path not present in this build stage
    }
    if (stats.isDirectory()) {
      for (const name of readdirSync(full)) if (!SKIP.has(name)) walk(join(full, name));
    } else if (stats.isFile()) {
      files.push({ path: relative(root, full).split(sep).join("/"), content: readFileSync(full) });
    }
  };
  for (const path of FINGERPRINT_PATHS) walk(join(root, path));
  return files;
}
