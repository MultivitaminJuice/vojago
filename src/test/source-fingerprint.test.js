import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { filesOnDisk, fingerprint } from "../../scripts/source-fingerprint.mjs";

test("fingerprint: same files in any order give the same value", () => {
  const a = { path: "src/a.js", content: "x" };
  const b = { path: "api/b.js", content: "y" };
  assert.equal(fingerprint([a, b]), fingerprint([b, a]));
  assert.match(fingerprint([a]), /^[0-9a-f]{12}$/);
});

test("fingerprint: content, path and an added file all change it", () => {
  const base = fingerprint([{ path: "src/a.js", content: "x" }]);
  assert.notEqual(fingerprint([{ path: "src/a.js", content: "z" }]), base);
  assert.notEqual(fingerprint([{ path: "src/c.js", content: "x" }]), base);
  assert.notEqual(
    fingerprint([
      { path: "src/a.js", content: "x" },
      { path: "src/new.js", content: "" },
    ]),
    base,
  );
});

test("filesOnDisk reads the listed paths and skips node_modules", () => {
  const root = mkdtempSync(join(tmpdir(), "fp-"));
  mkdirSync(join(root, "src/views"), { recursive: true });
  mkdirSync(join(root, "app-backend/node_modules/x"), { recursive: true });
  mkdirSync(join(root, "local"), { recursive: true });
  writeFileSync(join(root, "src/views/a.js"), "a");
  writeFileSync(join(root, "app-backend/node_modules/x/i.js"), "dep");
  writeFileSync(join(root, "local/secret.env"), "s");
  writeFileSync(join(root, "package.json"), "{}");
  assert.deepEqual(
    filesOnDisk(root)
      .map((f) => f.path)
      .sort(),
    ["package.json", "src/views/a.js"],
  );
});
