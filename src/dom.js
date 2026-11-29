// DOM helpers. Principle: user texts are NEVER inserted with innerHTML but
// always as text nodes — so titles, notes and names are harmless whatever they contain.

import { showToast } from "./ui/toast.js";

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

/**
 * Closest element matching `sel` from an event's target, or null (e.g. for delegated clicks).
 * @param {Event} event
 * @param {string} sel
 * @returns {HTMLElement | null}
 */
export const closestTarget = (event, sel) =>
  event.target instanceof Element
    ? /** @type {HTMLElement | null} */ (event.target.closest(sel))
    : null;

/**
 * Build an element.
 * @param {string} tag  e.g. "div.card.wide" or "button#save"
 * @param {object} [attrs] attributes; `text` sets textContent, `style` takes an object,
 *                         `on` takes { click: fn }, `dataset` takes an object.
 * @param {Array|Node|string} [children]
 */
export function el(tag, attrs = {}, children = []) {
  const [name, ...rest] = tag.split(/(?=[.#])/);
  const node = document.createElement(name || "div");
  for (const token of rest) {
    if (token[0] === ".") node.classList.add(token.slice(1));
    else if (token[0] === "#") node.id = token.slice(1);
  }
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "text") node.textContent = String(v);
    else if (k === "html")
      node.innerHTML = v; // only for our own, constant markup snippets
    // UI-4 exception: generic CSSOM setter for runtime values; every caller states its reason.
    else if (k === "style" && typeof v === "object") Object.assign(node.style, v);
    else if (k === "dataset") Object.assign(node.dataset, v);
    else if (k === "on") for (const [ev, fn] of Object.entries(v)) node.addEventListener(ev, fn);
    else if (k === "class") node.className += (node.className ? " " : "") + v;
    else node.setAttribute(k, v === true ? "" : String(v));
  }
  append(node, children);
  return node;
}

export function append(parent, children) {
  const list = Array.isArray(children) ? children : [children];
  for (const c of list) {
    if (c == null || c === false) continue;
    parent.appendChild(
      typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c,
    );
  }
  return parent;
}

export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
  return node;
}

/** Replaces the content of a container with new children. */
export function render(node, children) {
  return append(clear(node), children);
}

/** Inline SVG from constant path markup (never called with user data). */
export function icon(paths, size = 16) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  // UI-4 exception: the icon size is a parameter of this helper.
  svg.style.width = `${size}px`;
  svg.style.height = `${size}px`;
  svg.innerHTML = paths; // constant icon paths from icons.js
  return svg;
}

/**
 * Short feedback (src/ui/toast.js, CMP-TOAST). Without a kind, "Nicht …: …" messages are
 * errors and stay until closed; everything else disappears after 4 s.
 * @param {string} message
 * @param {{ kind?: "success" | "info" | "warning" | "error",
 *   action?: { label: string, run: () => void } }} [options]
 */
export function toast(message, options) {
  return showToast(message, options);
}
