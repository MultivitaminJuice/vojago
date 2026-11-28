// Pure helpers for scripts/deploy.mjs (ES-ADR-015). Kept free of I/O so they can be tested.

/**
 * Parses a simple KEY=VALUE file (comments with #, optional quotes).
 * @param {string} text
 * @returns {Record<string, string>}
 */
export function parseEnvFile(text) {
  /** @type {Record<string, string>} */
  const env = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (/^(["']).*\1$/.test(value)) value = value.slice(1, -1);
    env[key] = value;
  }
  return env;
}

/**
 * Build number and commit shown in the delivered page ("Build" row in More → Status → App,
 * src/shell.html). Returns null when the page does not show a commit.
 * @param {string} html
 * @returns {{ number: number, commit: string } | null}
 */
export function parseLiveBuild(html) {
  const match = /<span>Build<\/span><b>(\d+) · ([0-9a-f]{7})<\/b>/.exec(html);
  return match ? { number: Number(match[1]), commit: match[2] } : null;
}

/**
 * The webhook URL with build number and commit as query parameters, so Portainer passes them
 * to the build (docker-compose.yml build args BUILD_NUMBER and BUILD_COMMIT).
 * @param {string} webhook
 * @param {{ number: number, commit: string }} build
 */
export function webhookWithBuild(webhook, { number, commit }) {
  const url = new URL(webhook);
  url.searchParams.set("BUILD_NUMBER", String(number));
  url.searchParams.set("BUILD_COMMIT", commit);
  return url.toString();
}

/** Paths whose change needs a backup or one-time preparation before going live. */
const RISKY = [
  { pattern: /^db\//, reason: "database schema or migrations" },
  { pattern: /(^|\/)Dockerfile$/, reason: "container image" },
  { pattern: /^docker-compose\.yml$/, reason: "stack configuration" },
];

/**
 * @param {string[]} files changed files between the live and the new commit
 * @returns {string[]} one line per risky file
 */
export function riskyChanges(files) {
  const lines = [];
  for (const file of files) {
    const hit = RISKY.find((r) => r.pattern.test(file));
    if (hit) lines.push(`${file} (${hit.reason})`);
  }
  return lines;
}

/**
 * "AB:CD:…" or "abcd…" → lower-case hex without separators, for comparing fingerprints.
 * @param {string} fingerprint
 */
export function normalizeFingerprint(fingerprint) {
  return String(fingerprint || "")
    .replace(/[^0-9a-f]/gi, "")
    .toLowerCase();
}
