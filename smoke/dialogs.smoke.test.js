import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

// Confirmation dialog (CMP-DIALOG, INT-6): leaving a view with an unsaved change asks
// "Änderungen verwerfen?" in the app's own dialog, not with the browser's confirm().
// Focus starts on the safe button, Escape keeps editing, "Verwerfen" switches.
test("Dialog: ungespeicherte Änderung fragt vor dem Verlassen", async ({ page }) => {
  page.on("dialog", (d) => {
    throw new Error(`native dialog opened: ${d.message()}`);
  });
  await page.route("**/api/**", (route) =>
    route.request().url().endsWith("/api/auth/me")
      ? route.fulfill({ contentType: "application/json", body: "{" })
      : route.fulfill({
          status: 401,
          contentType: "application/json",
          body: JSON.stringify({ error: "nicht angemeldet" }),
        }),
  );
  // desktop: the trip sheet sits beside the content, the tab bar stays reachable
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto("/");
  await page.getByRole("tab", { name: "Reisen" }).click();
  await page.locator("#view-reise").getByRole("button", { name: "Bearbeiten" }).first().click();
  const field = page.locator("#trip-name");
  await field.fill("Geänderter Name, nicht gespeichert");

  const ask = page.getByRole("alertdialog", { name: "Änderungen verwerfen?" });
  await page.getByRole("tab", { name: "Karte" }).click();
  await expect(ask).toBeVisible();
  await expect(ask.getByRole("button", { name: "Weiter bearbeiten" })).toBeFocused();

  const { violations } = await new AxeBuilder({ page })
    .include(".dialog")
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);

  await page.keyboard.press("Escape");
  await expect(ask).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Reisen" })).toHaveAttribute("aria-selected", "true");
  await expect(field).toHaveValue("Geänderter Name, nicht gespeichert");

  await page.getByRole("tab", { name: "Karte" }).click();
  await ask.getByRole("button", { name: "Verwerfen" }).click();
  await expect(ask).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Karte" })).toHaveAttribute("aria-selected", "true");
});

// INT-4 level 2: deleting a trip is irreversible (its diary goes with it), so it asks first.
// "Abbrechen" keeps the trip, "Endgültig löschen" removes it.
test("Dialog: Reise löschen fragt vorher", async ({ page }) => {
  page.on("dialog", (d) => {
    throw new Error(`native dialog opened: ${d.message()}`);
  });
  await page.route("**/api/**", (route) =>
    route.request().url().endsWith("/api/auth/me")
      ? route.fulfill({ contentType: "application/json", body: "{" })
      : route.fulfill({
          status: 401,
          contentType: "application/json",
          body: JSON.stringify({ error: "nicht angemeldet" }),
        }),
  );
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto("/");
  await page.getByRole("tab", { name: "Reisen" }).click();
  await page.locator("#view-reise").getByRole("button", { name: "Bearbeiten" }).first().click();
  const name = await page.locator("#trip-name").inputValue();

  const ask = page.getByRole("alertdialog", { name: "Reise löschen?" });
  await page.getByRole("button", { name: "Reise löschen" }).click();
  await expect(ask).toContainText(name);
  await ask.getByRole("button", { name: "Abbrechen" }).click();
  await expect(ask).toHaveCount(0);
  await expect(page.locator("#trip-name")).toHaveValue(name);

  await page.getByRole("button", { name: "Reise löschen" }).click();
  await ask.getByRole("button", { name: "Endgültig löschen" }).click();
  await expect(ask).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "Reise gelöscht" })).toBeVisible();
});
