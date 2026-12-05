import { test } from "node:test";
import assert from "node:assert/strict";
import { appHeight } from "../app-height.js";

test("appHeight: a Mac web app uses the window height, not the larger screen", () => {
  // screen 982 px, window below the menu bar and above the Dock 880 px, no touch
  const r = appHeight({
    vv: 880,
    inner: 880,
    client: 880,
    screenH: 982,
    standalone: true,
    touch: false,
  });
  assert.deepEqual(r, { height: 880, keyboard: false });
});

test("appHeight: an iOS web app takes the screen height when only the status bar is missing", () => {
  const r = appHeight({
    vv: 797,
    inner: 797,
    client: 797,
    screenH: 844,
    standalone: true,
    touch: true,
  });
  assert.equal(r.height, 844);
});

test("appHeight: in the browser tab the window height counts", () => {
  const r = appHeight({
    vv: 700,
    inner: 700,
    client: 700,
    screenH: 844,
    standalone: false,
    touch: true,
  });
  assert.equal(r.height, 700);
});

test("appHeight: with the keyboard open the visual viewport counts", () => {
  const r = appHeight({
    vv: 450,
    inner: 797,
    client: 797,
    screenH: 844,
    standalone: true,
    touch: true,
  });
  assert.deepEqual(r, { height: 450, keyboard: true });
});
