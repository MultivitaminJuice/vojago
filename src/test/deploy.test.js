import assert from "node:assert/strict";
import test from "node:test";
import {
  isPrivateHost,
  normalizeFingerprint,
  parseEnvFile,
  parseLiveBuild,
  riskyChanges,
} from "../../scripts/deploy-lib.mjs";

test("parseEnvFile: comments, quotes and blank lines", () => {
  const env = parseEnvFile(
    '# comment\nDEPLOY_WEBHOOK_URL="http://192.168.1.2:3552/api/webhooks/trigger/abc"\n\nAPP_URL=http://host:8081\nBROKEN\n',
  );
  assert.deepEqual(env, {
    DEPLOY_WEBHOOK_URL: "http://192.168.1.2:3552/api/webhooks/trigger/abc",
    APP_URL: "http://host:8081",
  });
});

test("parseLiveBuild reads the Build row of the delivered page", () => {
  assert.deepEqual(parseLiveBuild("<div><span>Build</span><b>79 · e24ffe0</b></div>"), {
    label: "79 · e24ffe0",
    number: 79,
    commit: "e24ffe0",
    source: null,
  });
  // a build without BUILD_NUMBER/BUILD_COMMIT: only the content identifier
  assert.deepEqual(parseLiveBuild("<div><span>Build</span><b>3aa240370dd7e36a45e5</b></div>"), {
    label: "3aa240370dd7e36a45e5",
    number: null,
    commit: null,
    source: null,
  });
  // the source fingerprint row (ES-ADR-016)
  assert.equal(
    parseLiveBuild("<span>Build</span><b>x</b><span>Quellstand</span><b>735071552e41</b>")?.source,
    "735071552e41",
  );
  assert.equal(parseLiveBuild("<p>no build row</p>"), null);
});

test("isPrivateHost: home network and Tailscale only", () => {
  for (const host of [
    "192.168.1.20",
    "10.0.0.2",
    "172.16.0.1",
    "172.31.255.1",
    "100.64.1.2",
    "127.0.0.1",
    "localhost",
  ]) {
    assert.equal(isPrivateHost(host), true, host);
  }
  for (const host of [
    "8.8.8.8",
    "172.32.0.1",
    "100.128.0.1",
    "vojago.example.com",
    "192.168.1",
    "300.1.1.1",
  ]) {
    assert.equal(isPrivateHost(host), false, host);
  }
});

test("riskyChanges flags database, images and stack configuration", () => {
  assert.deepEqual(
    riskyChanges([
      "src/main.js",
      "db/migrate.js",
      "app-backend/Dockerfile",
      "docker-compose.yml",
      "README.md",
    ]),
    [
      "db/migrate.js (database schema or migrations)",
      "app-backend/Dockerfile (container image)",
      "docker-compose.yml (stack configuration)",
    ],
  );
});

test("normalizeFingerprint ignores separators and case", () => {
  assert.equal(normalizeFingerprint("AB:cd:01"), "abcd01");
});
