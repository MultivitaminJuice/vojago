import assert from "node:assert/strict";
import test from "node:test";
import { toastDuration, toastKind } from "../ui/toast.js";

test("toastDuration follows CMP-TOAST", () => {
  assert.equal(toastDuration("success", false), 4000);
  assert.equal(toastDuration("info", false), 4000);
  assert.equal(toastDuration("success", true), 8000, "with Rückgängig");
  assert.equal(toastDuration("error", false), null, "errors stay until closed");
  assert.equal(toastDuration("warning", true), null);
});

test("toastKind recognises the error pattern 'Nicht <Handlung>: <Grund>'", () => {
  assert.equal(toastKind("Nicht gespeichert: Verbindung unterbrochen"), "error");
  assert.equal(toastKind("Nicht gelöscht: keine Berechtigung"), "error");
  assert.equal(toastKind("Gespeichert"), "success");
  assert.equal(toastKind("Nicht mehr gültig"), "success", "no colon: not the error pattern");
});
