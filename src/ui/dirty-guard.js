// Warns before unsaved inline changes are lost — instead of silently dropping
// them when leaving (switching tabs, closing or reloading the page) OR saving
// them automatically without asking (both were tried and rightly rejected): it
// asks, like any normal app, with a "discard changes?" dialog.
import { confirmDialog } from "./dialog.js";

const tracked = new Set();

/** wireInlineEdit registers here automatically — no work at the call site. `el`
 * is the input field: every redraw (render() rebuilds whole lists, e.g.
 * renderVehicles()) creates fresh fields with fresh checks WITHOUT the old ones
 * unregistering — without the isConnected check below, an old check replaced by
 * a new field would stay forever and report "unsaved" everywhere after the
 * first change, even right after saving (seen: the question still came after
 * saving). */
export function trackDirty(isDirtyFn, el) {
  tracked.add({ isDirty: isDirtyFn, el });
}

// Right after "Verwerfen" the switch that asked runs; checks made by that same switch (a tab
// that opens a More sub-tab, say) must not ask a second time. Reset on the next task.
let discarding = false;

/** True when a tracked field holds a change that is not saved yet. */
export function hasUnsavedChanges() {
  if (discarding) return false;
  for (const entry of tracked) {
    if (!entry.el.isConnected) {
      tracked.delete(entry);
      continue;
    }
    try {
      if (entry.isDirty()) return true;
    } catch {
      tracked.delete(entry);
    }
  }
  return false;
}

/** Call before switching views inside the app (tab bar, More sub-tabs, closing
 * sheets, …). Resolves to true when it is fine to go on — nothing was open, or the
 * user explicitly chose "Verwerfen" (INT-6). Closing the browser tab keeps the
 * browser's own question below (beforeunload, the one allowed exception). */
export async function mayLeave() {
  if (!hasUnsavedChanges()) return true;
  const discard = await confirmDialog({
    title: "Änderungen verwerfen?",
    text: "Eine Änderung ist noch nicht gespeichert und geht verloren.",
    cancelLabel: "Weiter bearbeiten",
    confirmLabel: "Verwerfen",
    danger: true,
  });
  if (discard) {
    discarding = true;
    setTimeout(() => {
      discarding = false;
    });
  }
  return discard;
}

window.addEventListener("beforeunload", (e) => {
  if (hasUnsavedChanges()) {
    e.preventDefault();
    e.returnValue = "";
  }
});
