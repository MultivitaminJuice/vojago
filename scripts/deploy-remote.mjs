// Read-only queries to GitHub and ghcr.io for scripts/deploy.mjs (ES-ADR-018). Separate from
// deploy-lib.mjs, which stays free of I/O, so they can be tried on their own.

import { execFileSync } from "node:child_process";

/**
 * Check runs of a commit, newest first, via the GitHub CLI (uses its login).
 * @param {string} repository "owner/repo"
 * @param {string} commit full SHA
 * @returns {Array<{ name: string, status: string, conclusion: string | null }>}
 */
export function checkRuns(repository, commit) {
  const out = execFileSync(
    "gh",
    ["api", `repos/${repository}/commits/${commit}/check-runs`, "--jq", ".check_runs"],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
  return JSON.parse(out);
}

/** True when the image tag exists on ghcr.io (anonymous pull token: the packages are public). */
export async function imageExists(image) {
  const match = /^ghcr\.io\/([^:]+):(.+)$/.exec(image);
  if (!match) return false;
  const [, name, tag] = match;
  try {
    const tokenResponse = await fetch(`https://ghcr.io/token?scope=repository:${name}:pull`);
    const { token } = await tokenResponse.json();
    const response = await fetch(`https://ghcr.io/v2/${name}/manifests/${tag}`, {
      method: "HEAD",
      headers: {
        authorization: `Bearer ${token}`,
        accept: [
          "application/vnd.oci.image.index.v1+json",
          "application/vnd.oci.image.manifest.v1+json",
          "application/vnd.docker.distribution.manifest.list.v2+json",
          "application/vnd.docker.distribution.manifest.v2+json",
        ].join(", "),
      },
    });
    return response.ok;
  } catch {
    return false; // registry not reachable: treated as missing, the deploy stops
  }
}
