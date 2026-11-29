import { expect, test } from "@playwright/test";

// Toasts (CMP-TOAST, A11Y-6): deleting a place in the demo shows "… gelöscht · Rückgängig" as
// an announced status toast; "Rückgängig" brings the place back and closes the toast.
// Durations and the error/alert kind are covered by src/test/toast.test.js.
test("Toasts: Löschen mit Rückgängig wird angesagt und stellt den Ort wieder her", async ({
  page,
}) => {
  await page.route("**/api/**", (route) =>
    route.request().url().endsWith("/api/auth/me")
      ? route.fulfill({ contentType: "application/json", body: "{" })
      : route.fulfill({
          status: 401,
          contentType: "application/json",
          body: JSON.stringify({ error: "nicht angemeldet" }),
        }),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("tab", { name: "Logbuch" }).click();

  // place cards in the logbook are collapsed; open the first one and its details, then the editor
  const card = page.locator("details.jt-platz").first();
  const name = (await card.locator(":scope > summary b").textContent())?.trim();
  await card.locator(":scope > summary").click();
  await card.locator("details.jt-details > summary").click();
  await card.getByRole("button", { name: "Bearbeiten" }).click();
  await page.getByRole("button", { name: "Ort löschen" }).click();

  const stack = page.locator(".toast-stack");
  await expect(stack).toHaveAttribute("aria-live", "polite");
  const undo = stack.getByRole("status").filter({ hasText: "gelöscht" });
  await expect(undo).toBeVisible();
  await expect(page.locator("details.jt-platz", { hasText: name })).toHaveCount(0);

  await undo.getByRole("button", { name: "Rückgängig" }).click();
  await expect(undo).toHaveCount(0);
  await expect(page.locator("details.jt-platz", { hasText: name }).first()).toBeVisible();
});
