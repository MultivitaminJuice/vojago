import assert from "node:assert/strict";
import test from "node:test";
import {
  normalizeFingerprint,
  parseEnvFile,
  parseLiveBuild,
  riskyChanges,
  webhookWithBuild,
} from "../../scripts/deploy-lib.mjs";

test("parseEnvFile: comments, quotes and blank lines", () => {
  const env = parseEnvFile(
    '# comment\nPORTAINER_WEBHOOK_URL="https://host:9443/api/stacks/webhooks/abc"\n\nAPP_URL=http://host:8081\nBROKEN\n',
  );
  assert.deepEqual(env, {
    PORTAINER_WEBHOOK_URL: "https://host:9443/api/stacks/webhooks/abc",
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
  // Portainer CE: no build number, only the content identifier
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

test("webhookWithBuild adds build number and commit as query parameters", () => {
  const url = new URL(
    webhookWithBuild("https://host:9443/api/stacks/webhooks/abc", {
      number: 90,
      commit: "6142c0c",
    }),
  );
  assert.equal(url.pathname, "/api/stacks/webhooks/abc");
  assert.equal(url.searchParams.get("BUILD_NUMBER"), "90");
  assert.equal(url.searchParams.get("BUILD_COMMIT"), "6142c0c");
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
