// Toasts (CMP-TOAST, F-14, A11Y-6): short feedback in the shell's feedback zone.
//
// - success and info: 4 s; with an action ("Rückgängig"): 8 s; errors and warnings stay until
//   closed. Hovering pauses the countdown.
// - at most three at a time, the newest at the bottom; phone: bottom centre above the tab bar,
//   desktop: bottom right (src/styles.css, .toast-stack).
// - announced: the stack is a polite live region (success, info); errors and warnings carry
//   role="alert" and are announced at once.
// - the text is plain text (never HTML) and can be selected and copied.

import { el, icon } from "../dom.js";
import { ICON } from "../icons.js";

const MAX_TOASTS = 3;
const KINDS = ["success", "info", "warning", "error"];
const ICONS = {
  success: ICON.check,
  info: ICON.info,
  warning: ICON.alert,
  error: ICON.alertCircle,
};

/**
 * How long a toast stays, in ms; null = until closed.
 * @param {"success" | "info" | "warning" | "error"} kind
 * @param {boolean} hasAction
 * @returns {number | null}
 */
export function toastDuration(kind, hasAction) {
  if (kind === "error" || kind === "warning") return null;
  return hasAction ? 8000 : 4000;
}

/**
 * Kind of a toast when the caller does not say: messages that follow the error pattern
 * "Nicht <Handlung>: <Grund>" (CMP-TOAST) are errors, everything else is a success.
 * @param {string} message
 */
export function toastKind(message) {
  return /^Nicht [^:]+:/.test(String(message)) ? "error" : "success";
}

let stack = null;

function ensureStack() {
  if (stack?.isConnected) return stack;
  stack = el("div.toast-stack", { "aria-live": "polite", "aria-relevant": "additions" });
  (document.querySelector(".screen") || document.body).appendChild(stack);
  return stack;
}

/**
 * Shows a toast.
 * @param {string} message
 * @param {{ kind?: "success" | "info" | "warning" | "error",
 *   action?: { label: string, run: () => void } }} [options]
 * @returns {{ close: () => void }}
 */
export function showToast(message, { kind, action } = {}) {
  const type = KINDS.includes(kind) ? kind : toastKind(message);
  const container = ensureStack();
  const duration = toastDuration(type, Boolean(action));

  let timer = null;
  let remaining = duration;
  let startedAt = 0;
  const close = () => {
    clearTimeout(timer);
    node.classList.remove("show");
    setTimeout(() => node.remove(), 200);
  };
  const start = () => {
    if (remaining == null) return;
    startedAt = Date.now();
    timer = setTimeout(close, remaining);
  };
  const pause = () => {
    if (remaining == null) return;
    clearTimeout(timer);
    remaining = Math.max(1000, remaining - (Date.now() - startedAt));
  };

  const node = el(
    `div.toast-item.toast-${type}`,
    {
      role: type === "error" || type === "warning" ? "alert" : "status",
      on: { mouseenter: pause, mouseleave: start, focusin: pause, focusout: start },
    },
    [
      el("span.toast-icon", { "aria-hidden": "true" }, icon(ICONS[type], 18)),
      el("span.toast-text", { text: message }),
      action
        ? el("button.toast-action", {
            type: "button",
            text: action.label,
            on: {
              click: () => {
                close();
                action.run();
              },
            },
          })
        : null,
      el(
        "button.toast-close",
        { type: "button", "aria-label": "Meldung schließen", on: { click: close } },
        icon(ICON.close, 16),
      ),
    ],
  );

  container.appendChild(node);
  while (container.children.length > MAX_TOASTS) container.firstElementChild?.remove();
  requestAnimationFrame(() => node.classList.add("show"));
  start();
  return { close };
}
