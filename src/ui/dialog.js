// Confirmation dialog (CMP-DIALOG, INT-4 level 2, INT-6) instead of the browser's confirm().
//
// - title as a question, one or two sentences on the consequence, the main action on the
//   outer right; phone: a sheet from the bottom, from 600 px: centred, at most 480 px wide
//   (src/styles.css, .dialog).
// - focus goes to the first control, the safe one ("Abbrechen", "Weiter bearbeiten"), stays
//   inside (native modal <dialog>) and returns to the trigger afterwards.
// - Escape and a click on the backdrop count as "Abbrechen".
// - only one at a time: no dialog opens another one.

import { el } from "../dom.js";

let open = null;

/**
 * Asks a question and resolves to true (confirmed) or false (cancelled).
 * @param {{ title: string, text?: string, confirmLabel: string, cancelLabel?: string,
 *   danger?: boolean, media?: Node }} options
 * @returns {Promise<boolean>}
 */
export function confirmDialog({
  title,
  text,
  confirmLabel,
  cancelLabel = "Abbrechen",
  danger = false,
  media,
}) {
  if (open) return open; // CMP-DIALOG: no second dialog on top of the first
  const trigger = /** @type {HTMLElement | null} */ (document.activeElement);

  open = new Promise((resolve) => {
    let result = false;
    const titleId = "dialog-title";
    const textId = "dialog-text";
    const cancel = el("button.btn", { type: "button", text: cancelLabel });
    const confirm = el(danger ? "button.btn.danger" : "button.btn.primary", {
      type: "button",
      text: confirmLabel,
    });
    const dialog = /** @type {HTMLDialogElement} */ (
      el(
        "dialog.dialog",
        {
          role: danger ? "alertdialog" : "dialog",
          "aria-labelledby": titleId,
          "aria-describedby": text ? textId : null,
        },
        el("div.dialog-body", {}, [
          media ? el("div.dialog-media", {}, media) : null,
          el("h2.dialog-title", { id: titleId, text: title }),
          text ? el("p.dialog-text", { id: textId, text }) : null,
          el("div.dialog-actions", {}, [cancel, confirm]),
        ]),
      )
    );

    const finish = (value) => {
      result = value;
      dialog.close();
    };
    cancel.addEventListener("click", () => finish(false));
    confirm.addEventListener("click", () => finish(true));
    // the backdrop is the <dialog> element itself; the content sits in .dialog-body
    dialog.addEventListener("click", (e) => {
      if (e.target === dialog) finish(false);
    });
    // Escape answers the dialog only; without this the sheets' own Escape handler
    // (src/ui/sheets.js) would close the view underneath and keep the dialog open.
    dialog.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      finish(false);
    });
    dialog.addEventListener("close", () => {
      dialog.remove();
      open = null;
      // preventScroll: the trigger may sit in a sheet that is closing; scrolling it into
      // view would shift the overflow-hidden .screen.
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
      resolve(result);
    });

    document.body.appendChild(dialog);
    dialog.showModal(); // Escape fires "cancel" and closes with result false
    cancel.focus();
  });
  return open;
}
