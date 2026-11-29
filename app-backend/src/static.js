// Statische Auslieferung von public/ (der gebauten PWA) — auf Cloudflare
// Pages übernimmt das Pages selbst, hier brauchen wir ein kleines
// Äquivalent. Bewusst simpel: kein Cache-Busting, keine Kompression, kein
// Range-Request-Support — für einen Heimserver mit einer Handvoll Nutzern
// unnötig, kann bei Bedarf später ergänzt werden.
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

const TYP_NACH_ENDUNG = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  // MapLibre 6 wird als ES-Modul geladen — Browser lehnen Modulskripte mit
  // falschem Dateityp (z. B. application/octet-stream) ab.
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
};

/** Placeholder in public/index.html that the server fills with the map key at runtime. */
export const MAP_KEY_META = '<meta name="vojago-carto-key" content="">';

/**
 * Writes the CARTO map key into the page (ES-ADR-018 point 6: values that should not be baked
 * into a public image are passed at runtime). The key is a browser key and visible in every
 * tile URL anyway; it comes from the CARTO_API_KEY variable of the Arcane project.
 * @param {string} html
 * @param {string} key
 */
export function injectMapKey(html, key) {
  const safe = String(key || "").replace(/[^A-Za-z0-9_.-]/g, "");
  return html.replace(MAP_KEY_META, `<meta name="vojago-carto-key" content="${safe}">`);
}

/**
 * @param {string} basisVerzeichnis
 * @param {{ transformHtml?: (html: string) => string }} [options]
 */
export function createStaticHandler(basisVerzeichnis, { transformHtml = (html) => html } = {}) {
  const basis = normalize(basisVerzeichnis);
  const html = (inhalt) =>
    new Response(transformHtml(inhalt.toString("utf8")), {
      headers: { "content-type": "text/html; charset=utf-8" },
    });

  return async function serveStatic(request) {
    const url = new URL(request.url);
    let pfadname = decodeURIComponent(url.pathname);
    if (pfadname === "/") pfadname = "/index.html";

    const ziel = normalize(join(basis, pfadname));
    if (!ziel.startsWith(basis)) {
      return new Response("nicht gefunden", { status: 404 });
    }

    try {
      const info = await stat(ziel);
      if (!info.isFile()) throw new Error("kein File");
      const inhalt = await readFile(ziel);
      if (extname(ziel) === ".html") return html(inhalt);
      const typ = TYP_NACH_ENDUNG[extname(ziel)] || "application/octet-stream";
      return new Response(inhalt, { headers: { "content-type": typ } });
    } catch {
      // src/main.js liest eigene Client-Routen direkt aus location.pathname
      // (z. B. "/share/:token" für öffentliche Freigaben) — ein Pfad ohne
      // Dateiendung, der keine echte Datei trifft, bekommt deshalb
      // index.html statt eines 404en, genau wie bei einer SPA üblich. Ein
      // Pfad MIT Endung (z. B. ein Tippfehler bei einem Bild) bleibt ein
      // echtes 404.
      if (!extname(pfadname)) {
        try {
          return html(await readFile(join(basis, "index.html")));
        } catch {
          /* fällt unten auf 404 durch */
        }
      }
      return new Response("nicht gefunden", { status: 404 });
    }
  };
}
