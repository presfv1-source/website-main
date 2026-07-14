import { expect, test, type Page } from "@playwright/test";

const TEST_EMAIL = process.env.TEST_USER_EMAIL;
const TEST_PASSWORD = process.env.TEST_USER_PASSWORD;

async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel(/email/i).fill(TEST_EMAIL!);
  await page.getByLabel(/password/i).fill(TEST_PASSWORD!);
  await page.getByRole("button", { name: /sign in/i }).click();
  await expect(page).toHaveURL(/\/app\/dashboard/);
}

test.describe("canonical responsive lead workspace", () => {
  test.skip(
    !TEST_EMAIL || !TEST_PASSWORD,
    "Set TEST_USER_EMAIL and TEST_USER_PASSWORD to run authenticated workspace tests",
  );

  for (const viewport of [
    { name: "375px phone", width: 375, height: 812 },
    { name: "390px phone", width: 390, height: 844 },
    { name: "768px tablet", width: 768, height: 1024 },
    { name: "desktop", width: 1440, height: 900 },
  ]) {
    test(`${viewport.name}: queue opens one unclipped workspace and Back restores queue`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await login(page);
      await page.goto("/app/leads");

      const openLead = page.getByRole("button", { name: /^Open / }).first();
      await expect(openLead).toBeVisible();
      await openLead.click();
      await expect(page).toHaveURL(/\/app\/leads\/[^/?]+/);
      expect(new URL(page.url()).searchParams.get("returnTo")).toBe("/app/leads");

      const workspace = page.locator('[data-slot="sheet-content"]');
      await expect(workspace).toBeVisible();
      const bounds = await workspace.boundingBox();
      expect(bounds).not.toBeNull();
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport.width + 1);
      const overflow = await workspace.evaluate((element) => element.scrollWidth - element.clientWidth);
      expect(overflow).toBeLessThanOrEqual(1);

      await page.goBack();
      await expect(page).toHaveURL(/\/app\/leads(?:\?|$)/);

      await page.getByRole("button", { name: /^Open / }).first().click();
      await page.getByRole("button", { name: /close(?: lead workspace)?/i }).first().click();
      await expect(page).toHaveURL(/\/app\/leads(?:\?|$)/);
    });
  }

  test("old query and transcript links redirect to the canonical messages workspace", async ({ page }) => {
    await login(page);
    await page.goto("/app/leads");
    const href = await page.getByRole("button", { name: /^Open / }).first().getAttribute("data-lead-id");
    test.skip(!href, "Lead queue did not expose a testable lead id");

    await page.goto(`/app/transcript/${href}`);
    await expect(page).toHaveURL(new RegExp(`/app/leads/${href}\\?tab=messages`));
    await expect(page.getByRole("tab", { name: /messages/i })).toHaveAttribute("data-state", "active");
  });
});
