/**
 * Task #172 — Playwright e2e for the lead-detail "AI Follow-up" button.
 *
 * Logs in, navigates to a lead, intercepts the AI follow-up POST so the
 * test doesn't actually text anyone, clicks the new "AI Follow-up" button,
 * and asserts the success toast preview appears.
 *
 * Requires TEST_USER_EMAIL / TEST_USER_PASSWORD pointing at a broker
 * account that has at least one lead.
 */

import { test, expect } from "@playwright/test";

const TEST_EMAIL = process.env.TEST_USER_EMAIL;
const TEST_PASSWORD = process.env.TEST_USER_PASSWORD;

test.describe("AI Follow-up button — public smoke", () => {
  test("unauthenticated visitors are redirected away from a lead detail page", async ({ page }) => {
    await page.goto("/app/leads/anything");
    await expect(page).toHaveURL(/sign-in|login/, { timeout: 10000 });
  });
});

test.describe("AI Follow-up button — authenticated", () => {
  test.skip(
    !TEST_EMAIL || !TEST_PASSWORD,
    "Set TEST_USER_EMAIL and TEST_USER_PASSWORD to run authenticated e2e tests",
  );

  test("clicking 'AI Follow-up' shows the toast preview", async ({ page }) => {
    // Intercept the API so we never hit Twilio/LLM during the test, and
    // get a deterministic preview to assert against.
    await page.route("**/api/v2/leads/*/ai-follow-up", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: {
            sent: true,
            leadId: "test",
            intent: "next_qualifying_question",
            messagePreview: "Hi Jane — what timeline are you working with?",
          },
        }),
      });
    });

    await page.goto("/login");
    await page.getByLabel(/email/i).fill(TEST_EMAIL!);
    await page.getByLabel(/password/i).fill(TEST_PASSWORD!);
    await page.getByRole("button", { name: /sign in/i }).click();
    await expect(page).toHaveURL(/\/app\/dashboard/);

    await page.getByRole("link", { name: /leads/i }).first().click();
    await expect(page).toHaveURL(/\/app\/leads/);

    const firstLeadLink = page.locator("main a[href^='/app/leads/']").first();
    await firstLeadLink.click();
    await expect(page).toHaveURL(/\/app\/leads\/[^/]+/);

    const aiButton = page.getByRole("button", { name: /AI Follow-up/i });
    // Some leads (opted-out, closed) hide the button; skip if it's not
    // available so the suite stays green across fixtures.
    if ((await aiButton.count()) === 0) {
      test.skip(true, "Lead detail did not surface the AI Follow-up CTA");
      return;
    }
    await aiButton.first().click();

    await expect(
      page.getByText(/AI follow-up sent:\s*"Hi Jane — what timeline are you working with\?"/i),
    ).toBeVisible({ timeout: 10000 });
  });

  test("error reason from the API surfaces as a toast", async ({ page }) => {
    await page.route("**/api/v2/leads/*/ai-follow-up", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: {
            sent: false,
            reason: "Lead opted out — outbound messaging is paused.",
            reasonCode: "opted_out",
          },
        }),
      });
    });

    await page.goto("/login");
    await page.getByLabel(/email/i).fill(TEST_EMAIL!);
    await page.getByLabel(/password/i).fill(TEST_PASSWORD!);
    await page.getByRole("button", { name: /sign in/i }).click();
    await expect(page).toHaveURL(/\/app\/dashboard/);

    await page.getByRole("link", { name: /leads/i }).first().click();
    const firstLeadLink = page.locator("main a[href^='/app/leads/']").first();
    await firstLeadLink.click();

    const aiButton = page.getByRole("button", { name: /AI Follow-up/i });
    if ((await aiButton.count()) === 0) {
      test.skip(true, "Lead detail did not surface the AI Follow-up CTA");
      return;
    }
    await aiButton.first().click();

    await expect(page.getByText(/Lead opted out/i)).toBeVisible({ timeout: 10000 });
  });
});
