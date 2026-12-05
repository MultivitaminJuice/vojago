/**
 * The height the app frame gets (CSS variable --app-h, set in main.js).
 *
 * Normally the visible height of the window. With the keyboard open, the visual
 * viewport, so the view shrinks with it.
 *
 * Special case for iOS web apps with a transparent status bar: they sometimes report only
 * the area below the status bar, so the full screen height is used when it is only a little
 * larger. This applies to touch devices only: a Mac web app is also "standalone", and there
 * the screen is larger than the window by the menu bar and the Dock, so using it cut off
 * the bottom of the app (zoom buttons, legend).
 *
 * @param {{ vv: number, inner: number, client: number, screenH: number,
 *   standalone: boolean, touch: boolean }} m measured values
 * @returns {{ height: number, keyboard: boolean }}
 */
export function appHeight({ vv, inner, client, screenH, standalone, touch }) {
  const keyboard = Boolean(vv && inner && vv < inner - 120);
  const base = keyboard ? vv : Math.max(vv, inner, client);
  const statusBarGap = screenH > base && screenH - base < 160;
  const height = !keyboard && standalone && touch && statusBarGap ? screenH : base;
  return { height, keyboard };
}
