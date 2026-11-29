#!/usr/bin/env node
// The only way to put VOJAĜO live (ES-ADR-012, ES-ADR-016, ES-ADR-018, docs/decisions/ADR-004).
//
//   npm run deploy
//
// 1. checks: branch main, nothing uncommitted, pushed, format/lint/types and tests green;
//    the CI run for the commit is green (waits while it runs) and both images with the
//    commit's tag exist on ghcr.io
// 2. shows what is live and what goes live; warns on database, image or stack changes
// 3. asks for the word "deploy"
// 4. calls the deploy webhook of the project (Arcane: Git sync, pull images, redeploy)
// 5. polls the app until it shows exactly this commit ("Build <number> · <commit>", API-6),
//    otherwise exits with 1; the source fingerprint (ES-ADR-017) is shown as well
//
// Settings come from local/deploy.env (git-ignored; template in local.example/). The webhook
// URL is a secret and is never printed.

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { stdin as input, stdout as output } from "node:process";
import { createInterface } from "node:readline/promises";
import { connect as connectTcp } from "node:net";
import { connect as connectTls } from "node:tls";
import { fileURLToPath } from "node:url";
import {
  ciState,
  githubRepo,
  isPrivateHost,
  normalizeFingerprint,
  parseEnvFile,
  parseLiveBuild,
  riskyChanges,
} from "./deploy-lib.mjs";
import { checkRuns, imageExists } from "./deploy-remote.mjs";
import { FINGERPRINT_PATHS, fingerprint } from "./source-fingerprint.mjs";

const ROOT = new URL("../", import.meta.url);
// DEPLOY_ENV_FILE only for testing the script against a dummy settings file.
const ENV_FILE = process.env.DEPLOY_ENV_FILE
  ? new URL(`file://${process.env.DEPLOY_ENV_FILE}`)
  : new URL("local/deploy.env", ROOT);
// What was deployed last: commit and source fingerprint, next to the settings file.
const LAST_DEPLOY = new URL("last-deploy.json", ENV_FILE);
const POLL_INTERVAL_MS = 10_000;
// Arcane answers 202 before the build starts, and both images are rebuilt; the first deploys
// show how long that takes. DEPLOY_TIMEOUT_MINUTES in local/deploy.env overrides it.
const DEFAULT_TIMEOUT_MINUTES = 20;
// How long to wait for the CI run of the commit (tests plus both images take a few minutes).
const CI_TIMEOUT_MS = 30 * 60_000;
const CI_POLL_MS = 15_000;
// Images the CI publishes per commit: ghcr.io/<owner>/<repo>-<service> (ES-ADR-018).
const IMAGE_SERVICES = ["app", "ingest"];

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
for (const key of ["DEPLOY_WEBHOOK_URL", "APP_URL"]) {
  if (!env[key]) fail(`${key} is not set in local/deploy.env.`);
}
const POLL_TIMEOUT_MS =
  (Number(env.DEPLOY_TIMEOUT_MINUTES) > 0
    ? Number(env.DEPLOY_TIMEOUT_MINUTES)
    : DEFAULT_TIMEOUT_MINUTES) * 60_000;

// ---------- 1. checks ----------
console.log("1. Checks");
git("fetch", "--quiet", "origin");
if (git("branch", "--show-current") !== "main") fail("Deploy only from the branch main.");
if (git("status", "--porcelain", "--untracked-files=no")) fail("There are uncommitted changes.");
if (git("rev-parse", "HEAD") !== git("rev-parse", "origin/main")) {
  fail("main is not the same as origin/main. Push or pull first; the deploy builds origin/main.");
}
run("format, lint, type check", "npm", ["run", "check", "--silent"]);
run("tests", "npm", ["test", "--silent"]);
run("app-backend tests", "npm", ["--prefix", "app-backend", "test", "--silent"]);
run("tracker-backend tests", "npm", ["--prefix", "tracker-backend", "test", "--silent"]);

// DEPLOY_GITHUB_REPO only for testing the script from a clone whose origin is not GitHub.
const repo = process.env.DEPLOY_GITHUB_REPO || githubRepo(git("remote", "get-url", "origin"));
if (!repo) fail("origin is not a GitHub repository; the CI status cannot be checked.");
const sha = git("rev-parse", "HEAD");
const shortSha = git("rev-parse", "--short=7", "HEAD");
await waitForCi(repo, sha);
for (const service of IMAGE_SERVICES) {
  const image = `ghcr.io/${repo.toLowerCase()}-${service}:${shortSha}`;
  if (!(await imageExists(image))) {
    fail(`${image} does not exist. The CI did not publish it; nothing was deployed.`);
  }
  console.log(`  image ${image} … found`);
}

// ---------- 2. what goes live ----------
const next = {
  number: Number(git("rev-list", "--count", "HEAD")),
  commit: git("rev-parse", "--short=7", "HEAD"),
  source: sourceFingerprintOfHead(),
};
const live = await liveBuild();
const last = readLastDeploy();
// The app shows its commit (ES-ADR-018); for an older build without it, the last deploy
// record tells which commit has the source fingerprint that is live.
const liveCommit =
  live?.commit ?? (live?.source && last?.source === live.source ? last.commit : null);
console.log(
  `\n2. Live: ${live ? `Build ${live.label}${!live.commit && liveCommit ? ` (commit ${liveCommit})` : ""}` : "not reachable"}`,
);
console.log(`   New:  Build ${next.number} · ${next.commit} (source ${next.source})`);
if (live?.commit === next.commit) fail("This commit is already live.");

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
console.log("\n4. Calling the deploy webhook …");
const status = await callWebhook(env.DEPLOY_WEBHOOK_URL);
if (status < 200 || status >= 300) {
  fail(
    `The webhook answered ${status}. Check the project in Arcane (webhook token, Git sync; ` +
      "for a private repository a valid Git token).",
  );
}
console.log(`   The webhook answered ${status}; the project now pulls the new images.`);

// ---------- 5. verify ----------
console.log(`\n5. Waiting until ${env.APP_URL} shows Build ${next.number} · ${next.commit} …`);
const deadline = Date.now() + POLL_TIMEOUT_MS;
let seen = live;
while (Date.now() < deadline) {
  await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  seen = await liveBuild();
  if (seen?.commit === next.commit) {
    writeFileSync(
      LAST_DEPLOY,
      `${JSON.stringify({ commit: next.commit, source: next.source, at: new Date().toISOString() }, null, 2)}\n`,
    );
    console.log(`\n✓ Live: Build ${seen.label} (source ${seen.source ?? "unknown"})`);
    if (seen.source && seen.source !== next.source) {
      console.log(
        `  Note: the source fingerprint differs from the local one (${next.source}); check ` +
          "FINGERPRINT_PATHS in scripts/source-fingerprint.mjs against the Dockerfiles.",
      );
    }
    process.exit(0);
  }
  output.write(".");
}
fail(
  `Not confirmed after ${POLL_TIMEOUT_MS / 60_000} minutes; the app shows ` +
    `${seen ? `Build ${seen.label}` : "nothing (not reachable)"}. Look at the project in ` +
    "Arcane: images not pulled, or a container that does not start.",
);

// ---------- helpers ----------
/** Waits while the CI run of the commit is in progress; fails on a red or missing run. */
async function waitForCi(repository, commit) {
  const until = Date.now() + CI_TIMEOUT_MS;
  let shown = "";
  for (;;) {
    let runs;
    try {
      runs = checkRuns(repository, commit);
    } catch {
      fail("The CI status could not be read (is the GitHub CLI `gh` installed and logged in?).");
    }
    const { state, detail } = ciState(runs);
    if (state === "success") {
      console.log(`  CI for ${commit.slice(0, 7)} … green`);
      return;
    }
    if (state === "failure")
      fail(`The CI for this commit failed (${detail}); nothing was deployed.`);
    if (Date.now() > until)
      fail(`The CI did not finish in time (${detail}); nothing was deployed.`);
    if (detail !== shown) console.log(`  CI for ${commit.slice(0, 7)} … waiting (${detail})`);
    shown = detail;
    await new Promise((resolve) => setTimeout(resolve, CI_POLL_MS));
  }
}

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
 * POST to the deploy webhook. The URL carries a secret token and is never printed.
 * - https://: the server's certificate is pinned by its SHA-256 fingerprint
 *   (DEPLOY_TLS_FINGERPRINT); the request is only sent after it matches (self-signed
 *   certificates are common on home servers).
 * - http://: allowed only for home-network and Tailscale addresses (ES-ADR-016, ES-ADR-008),
 *   where Arcane is reachable without TLS.
 * @returns {Promise<number>} HTTP status
 */
function callWebhook(href) {
  const url = new URL(href);
  const request =
    `POST ${url.pathname}${url.search} HTTP/1.1\r\nHost: ${url.host}\r\n` +
    "Content-Length: 0\r\nConnection: close\r\n\r\n";
  let socket;
  if (url.protocol === "http:") {
    if (!isPrivateHost(url.hostname)) {
      fail(
        "DEPLOY_WEBHOOK_URL uses http:// for an address outside the home network. Use https://.",
      );
    }
    socket = connectTcp({ host: url.hostname, port: Number(url.port || 80) }, () => {
      socket.write(request);
    });
  } else if (url.protocol === "https:") {
    const pinned = normalizeFingerprint(env.DEPLOY_TLS_FINGERPRINT);
    socket = connectTls(
      {
        host: url.hostname,
        port: Number(url.port || 443),
        servername: /^[\d.]+$/.test(url.hostname) ? undefined : url.hostname,
        // The fingerprint check below replaces the CA check for the server's own certificate.
        rejectUnauthorized: false,
      },
      () => {
        const shown = socket.getPeerCertificate().fingerprint256;
        if (!pinned) {
          socket.destroy();
          fail(
            "DEPLOY_TLS_FINGERPRINT is not set. The server's certificate has the SHA-256 " +
              `fingerprint\n  ${shown}\nCompare it with the certificate in your browser or on ` +
              "the server and put it into local/deploy.env.",
          );
        }
        if (normalizeFingerprint(shown) !== pinned) {
          socket.destroy();
          fail("The server's certificate does not match DEPLOY_TLS_FINGERPRINT. Nothing was sent.");
        }
        socket.write(request);
      },
    );
  } else {
    fail("DEPLOY_WEBHOOK_URL must start with https:// or (home network only) http://.");
  }
  return new Promise((resolve) => {
    let head = "";
    socket.on("data", (chunk) => {
      head += chunk.toString("latin1");
    });
    socket.on("end", () => resolve(Number(/^HTTP\/1\.[01] (\d{3})/.exec(head)?.[1] || 0)));
    socket.on("error", (error) => fail(`Deploy webhook not reachable: ${error.message}`));
  });
}
