import { createReadStream, existsSync, readFileSync } from "node:fs";
import { extname, join, normalize, resolve } from "node:path";
import { createServer } from "node:http";

const root = resolve(process.argv[2] || "public");
const port = Number(process.argv[3] || 4173);
// Send the build's Content-Security-Policy like app-backend does (security-headers.js), so the
// smoke tests run under the same policy as production. The browser applies it only as a header.
const cspFile = join(root, "csp.txt");
const csp = existsSync(cspFile) ? readFileSync(cspFile, "utf8").trim() : "";

const types = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  // MapLibre 6 wird als ES-Modul geladen — Browser lehnen Modulskripte mit
  // falschem Dateityp (z. B. application/octet-stream) ab.
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
};

createServer((req, res) => {
  const url = new URL(req.url || "/", `http://127.0.0.1:${port}`);
  const requested = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, "");
  let file = resolve(join(root, requested === "/" ? "index.html" : requested));
  if (!file.startsWith(root) || !existsSync(file)) file = resolve(join(root, "index.html"));
  res.setHeader("content-type", types[extname(file)] || "application/octet-stream");
  if (csp) res.setHeader("content-security-policy", csp);
  createReadStream(file)
    .on("error", () => {
      res.writeHead(404);
      res.end("not found");
    })
    .pipe(res);
}).listen(port, "127.0.0.1");
