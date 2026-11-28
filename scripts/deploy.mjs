#!/usr/bin/env node
// The only way to put VOJAĜO live (ES-ADR-012, ES-ADR-015, docs/decisions/ADR-002).
//
//   npm run deploy
//
// 1. checks: branch main, nothing uncommitted, pushed, format/lint/types and tests green
// 2. shows what is live and what goes live; warns on database, image or stack changes
// 3. asks for the word "deploy"
// 4. calls the Portainer stack webhook with BUILD_NUMBER and BUILD_COMMIT
// 5. polls the app until it shows the new commit (API-6), otherwise exits with 1
//
// Settings come from local/deploy.env (git-ignored; template in local.example/). The webhook
// URL is a secret and is never printed.

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { stdin as input, stdout as output } from "node:process";
import { createInterface } from "node:readline/promises";
import { connect } from "node:tls";
import { fileURLToPath } from "node:url";
import {
  normalizeFingerprint,
  parseEnvFile,
  parseLiveBuild,
  riskyChanges,
  webhookWithBuild,
} from "./deploy-lib.mjs";
import { FINGERPRINT_PATHS, fingerprint } from "./source-fingerprint.mjs";

const ROOT = new URL("../", import.meta.url);
// DEPLOY_ENV_FILE only for testing the script against a dummy settings file.
const ENV_FILE = process.env.DEPLOY_ENV_FILE
  ? new URL(`file://${process.env.DEPLOY_ENV_FILE}`)
  : new URL("local/deploy.env", ROOT);
// What was deployed last: commit and source fingerprint, next to the settings file.
const LAST_DEPLOY = new URL("last-deploy.json", ENV_FILE);
const POLL_INTERVAL_MS = 10_000;
const POLL_TIMEOUT_MS = 15 * 60_000;

const fail = (message) => {
  console.error(`\n✗ ${message}`);
  process.exit(1);
};
const git = (...args) =>
  execFileSync("git", args, {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
const run = (label, command, args) => {
  console.log(`  ${label} …`);
  const result = spawnSync(command, args, { cwd: ROOT, stdio: ["ignore", "ignore", "inherit"] });
  if (result.status !== 0) fail(`${label} failed. Fix it first; nothing was deployed.`);
};

// ---------- settings ----------
if (!existsSync(ENV_FILE)) {
  fail(
    "local/deploy.env is missing. Copy local.example/deploy.env.example to local/deploy.env " +
      "and fill in the values (see the comments in the file).",
  );
}
const env = parseEnvFile(readFileSync(ENV_FILE, "utf8"));
for (const key of ["PORTAINER_WEBHOOK_URL", "APP_URL"]) {
  if (!env[key]) fail(`${key} is not set in local/deploy.env.`);
}

// ---------- 1. checks ----------
console.log("1. Checks");
git("fetch", "--quiet", "origin");
if (git("branch", "--show-current") !== "main") fail("Deploy only from the branch main.");
if (git("status", "--porcelain", "--untracked-files=no")) fail("There are uncommitted changes.");
if (git("rev-parse", "HEAD") !== git("rev-parse", "origin/main")) {
  fail("main is not the same as origin/main. Push or pull first; Portainer builds origin/main.");
}
run("format, lint, type check", "npm", ["run", "check", "--silent"]);
run("tests", "npm", ["test", "--silent"]);
run("app-backend tests", "npm", ["--prefix", "app-backend", "test", "--silent"]);
run("tracker-backend tests", "npm", ["--prefix", "tracker-backend", "test", "--silent"]);

// ---------- 2. what goes live ----------
const next = {
  number: Number(git("rev-list", "--count", "HEAD")),
  commit: git("rev-parse", "--short=7", "HEAD"),
  source: sourceFingerprintOfHead(),
};
const live = await liveBuild();
const last = readLastDeploy();
// The app shows the commit only when the build got it; otherwise the last deploy record
// tells which commit has the source fingerprint that is live.
const liveCommit =
  live?.commit ?? (live?.source && last?.source === live.source ? last.commit : null);
console.log(
  `\n2. Live: ${live ? `source ${live.source ?? "unknown"}${liveCommit ? ` (commit ${liveCommit})` : ""}` : "not reachable"}`,
);
console.log(`   New:  source ${next.source} (commit ${next.commit})`);
if (live?.source === next.source) fail("This source is already live.");

let files = [];
if (liveCommit && hasCommit(liveCommit)) {
  console.log(
    `\n   Commits that go live:\n${indent(git("log", "--oneline", `${liveCommit}..HEAD`))}`,
  );
  files = git("diff", "--name-only", `${liveCommit}..HEAD`).split("\n").filter(Boolean);
} else {
  console.log("   The live commit is not known here; every change counts as new.");
  files = git("ls-files").split("\n");
}
const risky = riskyChanges(files);

// One line iterator for all questions: with piped input, rl.question() would drop lines
// that arrive before the question is asked.
const rl = createInterface({ input, terminal: false });
const lines = rl[Symbol.asyncIterator]();
const ask = async (prompt) => {
  output.write(prompt);
  const { value } = await lines.next();
  return String(value ?? "").trim();
};
if (risky.length > 0) {
  console.log(
    `\n   ⚠ Changes that need a backup and may need one-time steps:\n${indent(risky.join("\n"))}`,
  );
  console.log('   Read the section "Before the next deploy" in README.md.');
  const answer = await ask('   Backup taken and one-time steps done? Type "yes": ');
  if (answer !== "yes") fail("Stopped before deploying.");
}

// ---------- 3. confirm ----------
const word = await ask('\n3. Type "deploy" to put this commit live: ');
rl.close();
if (word !== "deploy") fail("Stopped before deploying.");

// ---------- 4. webhook ----------
console.log("\n4. Calling the Portainer webhook …");
const status = await callWebhook(webhookWithBuild(env.PORTAINER_WEBHOOK_URL, next));
if (status < 200 || status >= 300) {
  fail(
    `Portainer answered ${status}. Check the stack in Portainer (GitOps updates: webhook; ` +
      "for a private repository a valid Git token).",
  );
}
console.log(`   Portainer answered ${status}; it now pulls origin/main and builds.`);

// ---------- 5. verify ----------
console.log(`\n5. Waiting until ${env.APP_URL} shows source ${next.source} …`);
const deadline = Date.now() + POLL_TIMEOUT_MS;
let seen = live;
while (Date.now() < deadline) {
  await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  seen = await liveBuild();
  if (seen?.source === next.source) {
    writeFileSync(
      LAST_DEPLOY,
      `${JSON.stringify({ commit: next.commit, source: next.source, at: new Date().toISOString() }, null, 2)}\n`,
    );
    console.log(`\n✓ Live: source ${seen.source} = commit ${next.commit}`);
    process.exit(0);
  }
  output.write(".");
}
fail(
  `Not confirmed after ${POLL_TIMEOUT_MS / 60_000} minutes; the app shows ` +
    `${seen ? `source ${seen.source ?? "unknown"}` : "nothing (not reachable)"}. Look at the ` +
    "stack in Portainer: a failed build or a container that does not start.",
);

// ---------- helpers ----------
async function liveBuild() {
  try {
    const response = await fetch(new URL(`/?deploycheck=${Date.now()}`, env.APP_URL));
    return response.ok ? parseLiveBuild(await response.text()) : null;
  } catch {
    return null; // app not reachable (e.g. restarting); the caller treats this as "unknown"
  }
}

/** Fingerprint of the tracked files of HEAD; the tree is clean, so disk equals HEAD. */
function sourceFingerprintOfHead() {
  const root = fileURLToPath(ROOT);
  const paths = git("ls-files", "-z", "--", ...FINGERPRINT_PATHS)
    .split("\0")
    .filter(Boolean);
  return fingerprint(paths.map((path) => ({ path, content: readFileSync(`${root}${path}`) })));
}

function readLastDeploy() {
  try {
    return JSON.parse(readFileSync(LAST_DEPLOY, "utf8"));
  } catch {
    return null; // no deploy recorded yet
  }
}

function hasCommit(commit) {
  try {
    git("cat-file", "-e", `${commit}^{commit}`);
    return true;
  } catch {
    return false; // commit not in the local history
  }
}

function indent(text) {
  return text
    .split("\n")
    .map((line) => `     ${line}`)
    .join("\n");
}

/**
 * POST to the webhook over TLS. Portainer usually has a self-signed certificate, so the
 * certificate is pinned by its SHA-256 fingerprint (PORTAINER_TLS_FINGERPRINT) and the request
 * is only sent after the fingerprint matches. Plain http:// URLs are refused.
 * @returns {Promise<number>} HTTP status
 */
function callWebhook(href) {
  const url = new URL(href);
  if (url.protocol !== "https:") fail("PORTAINER_WEBHOOK_URL must start with https://.");
  const pinned = normalizeFingerprint(env.PORTAINER_TLS_FINGERPRINT);
  return new Promise((resolve) => {
    const socket = connect(
      {
        host: url.hostname,
        port: Number(url.port || 443),
        servername: /^[\d.]+$/.test(url.hostname) ? undefined : url.hostname,
        // The fingerprint check below replaces the CA check for Portainer's own certificate.
        rejectUnauthorized: false,
      },
      () => {
        const shown = socket.getPeerCertificate().fingerprint256;
        const actual = normalizeFingerprint(shown);
        if (!pinned) {
          socket.destroy();
          fail(
            "PORTAINER_TLS_FINGERPRINT is not set. Portainer's certificate has the SHA-256 " +
              `fingerprint\n  ${shown}\nCompare it with ` +
              "Portainer (Settings → SSL certificate, or your browser's certificate view) and " +
              "put it into local/deploy.env.",
          );
        }
        if (actual !== pinned) {
          socket.destroy();
          fail(
            "Portainer's certificate does not match PORTAINER_TLS_FINGERPRINT. Nothing was sent.",
          );
        }
        socket.write(
          `POST ${url.pathname}${url.search} HTTP/1.1\r\nHost: ${url.host}\r\n` +
            "Content-Length: 0\r\nConnection: close\r\n\r\n",
        );
      },
    );
    let head = "";
    socket.on("data", (chunk) => {
      head += chunk.toString("latin1");
    });
    socket.on("end", () => resolve(Number(/^HTTP\/1\.[01] (\d{3})/.exec(head)?.[1] || 0)));
    socket.on("error", (error) => fail(`Portainer not reachable: ${error.message}`));
  });
}
