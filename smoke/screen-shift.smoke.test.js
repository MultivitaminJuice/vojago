import { expect, test } from "@playwright/test";

// .screen is overflow: hidden. If the browser scrolls it to reveal a focused element (one in a
// sheet below the screen), the whole app shifts up: the header disappears, the map controls
// move away and gestures land in the wrong places, with no way for the user to scroll back.
test("App-Rahmen verrutscht nicht durch Fokus in geschlossenen Ansichten", async ({ page }) => {
  await page.route("**/api/**", (route) =>
    route.request().url().endsWith("/api/auth/me")
      ? route.fulfill({ contentType: "application/json", body: "{" })
      : route.fulfill({
          status: 401,
          contentType: "application/json",
          body: JSON.stringify({ error: "nicht angemeldet" }),
        }),
  );
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await page.getByRole("tab", { name: "Karte" }).click();

  const screenScroll = () => page.evaluate(() => document.querySelector(".screen")?.scrollTop);

  // a control in a closed sheet must not pull the frame up
  await page.evaluate(() => document.getElementById("tag-save")?.focus());
  await expect.poll(screenScroll).toBe(0);
  await expect(page.locator("#tag-sheet")).toBeHidden();

  // open and close an editor, then the map controls are still in place
  await page.getByRole("tab", { name: "Reisen" }).click();
  await page.locator("#view-reise").getByRole("button", { name: "Bearbeiten" }).first().click();
  await expect(page.locator("#trip-sheet")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#trip-sheet")).toBeHidden();
  await page.getByRole("tab", { name: "Karte" }).click();
  await expect.poll(screenScroll).toBe(0);
  await expect(page.getByRole("button", { name: "Vergrößern" })).toBeInViewport();
  await expect(page.getByRole("button", { name: "Verkleinern" })).toBeInViewport();
});
