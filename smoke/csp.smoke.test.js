import { expect, test } from "@playwright/test";

// SEC-9, UI-4, WEB-4: the page runs under the build's Content-Security-Policy (public/csp.txt,
// sent as a header by smoke/static-server.mjs) and style-src has no 'unsafe-inline'. Every main
// area and every "Mehr" sub-tab loads without a single securitypolicyviolation event, and the
// map still renders (MapLibre sets its styles through the CSSOM, which the policy allows).
const WIDTHS = { phone: 390, desktop: 1280 };

for (const [label, width] of Object.entries(WIDTHS)) {
  test(`CSP (${label}): keine Verstöße in den Hauptbereichen`, async ({ page, baseURL }) => {
    await page.addInitScript(() => {
      window.__cspViolations = [];
      document.addEventListener("securitypolicyviolation", (e) => {
        window.__cspViolations.push(
          `${e.effectiveDirective} blocked ${e.blockedURI || "inline"} (${e.sourceFile || "?"}:${e.lineNumber})`,
        );
      });
    });
    await page.route("**/*", (route) => {
      const url = route.request().url();
      // Stay offline: map tiles from external hosts are not needed for this check.
      if (!url.startsWith(String(baseURL))) return route.abort();
      if (url.endsWith("/api/auth/me")) {
        return route.fulfill({ contentType: "application/json", body: "{" });
      }
      if (url.includes("/api/")) {
        return route.fulfill({
          status: 401,
          contentType: "application/json",
          body: JSON.stringify({ error: "nicht angemeldet" }),
        });
      }
      return route.continue();
    });
    await page.setViewportSize({ width, height: 900 });

    const response = await page.goto("/");
    expect(response?.headers()["content-security-policy"]).toMatch(/style-src 'self'(;|$)/);
    await expect(page.locator("#trip-context-reise").getByText("Alpen-Runde")).toBeVisible();

    for (const area of ["Karte", "Reisen", "Logbuch", "Mehr"]) {
      await page.getByRole("tab", { name: area }).click();
      await expect(page.getByRole("tab", { name: area })).toHaveAttribute("aria-selected", "true");
      if (area === "Karte") {
        await expect(page.locator("#map canvas.maplibregl-canvas")).toBeVisible();
        await expect(page.locator("#map .maplibregl-marker").first()).toBeVisible();
      }
    }
    for (const sub of ["Wache", "Status", "Einstellungen"]) {
      await page.getByRole("button", { name: sub, exact: true }).click();
      await expect(page.getByRole("button", { name: sub, exact: true })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
    }

    expect(await page.evaluate(() => window.__cspViolations)).toEqual([]);
  });
}
