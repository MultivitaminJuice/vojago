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
 * The "Build" row of the delivered page (More → Status → App, src/shell.html). It shows
 * "number · commit" when the build got BUILD_NUMBER/BUILD_COMMIT, otherwise only a content
 * identifier (a build without these arguments, e.g. a local one). The label changes
 * with every new build either way. Returns null when the page has no Build row.
 * @param {string} html
 * @returns {{ label: string, number: number | null, commit: string | null, source: string | null } | null}
 */
export function parseLiveBuild(html) {
  const row = /<span>Build<\/span><b>([^<]+)<\/b>/.exec(html);
  if (!row) return null;
  const label = row[1].trim();
  const match = /^(\d+) · ([0-9a-f]{7})$/.exec(label);
  const source = /<span>Quellstand<\/span><b>([0-9a-f]{12})<\/b>/.exec(html)?.[1] ?? null;
  return match
    ? { label, number: Number(match[1]), commit: match[2], source }
    : { label, number: null, commit: null, source };
}

/**
 * True for addresses that only exist in a home network or a Tailscale tailnet, where a deploy
 * webhook may be called over plain http:// (ES-ADR-016: Arcane is reachable only there).
 * IPv4 only: 127/8, 10/8, 172.16/12, 192.168/16, 100.64/10 (Tailscale), and "localhost".
 * @param {string} hostname
 */
export function isPrivateHost(hostname) {
  if (hostname === "localhost") return true;
  const parts = hostname.split(".").map(Number);
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) {
    return false;
  }
  const [a, b] = parts;
  return (
    a === 127 ||
    a === 10 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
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

/** CI jobs that must have succeeded for a commit before it may be deployed (ES-ADR-018). */
export const REQUIRED_CHECKS = ["Test, build and audit", "Build and publish images"];

/**
 * State of the required CI jobs for a commit, from GitHub's check runs.
 * @param {Array<{ name: string, status: string, conclusion: string | null }>} runs
 * @param {string[]} [required]
 * @returns {{ state: "success" | "pending" | "failure", detail: string }}
 */
export function ciState(runs, required = REQUIRED_CHECKS) {
  const lines = [];
  let pending = false;
  for (const name of required) {
    // a job can run more than once (re-run): the newest entry comes first
    const run = runs.find((r) => r.name === name);
    if (!run) {
      pending = true;
      lines.push(`${name}: not started`);
    } else if (run.status !== "completed") {
      pending = true;
      lines.push(`${name}: ${run.status}`);
    } else if (run.conclusion !== "success") {
      return { state: "failure", detail: `${name}: ${run.conclusion}` };
    } else {
      lines.push(`${name}: success`);
    }
  }
  return { state: pending ? "pending" : "success", detail: lines.join(", ") };
}

/**
 * "owner/repo" from a GitHub remote URL (https or ssh).
 * @param {string} url
 */
export function githubRepo(url) {
  const match = /github\.com[:/]([^/]+)\/([^/]+?)(?:\.git)?\/?$/.exec(String(url).trim());
  return match ? `${match[1]}/${match[2]}` : null;
}
