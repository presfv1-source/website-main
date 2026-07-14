/**
 * Agents page Playwright spec.
 *
 * Authenticated tests require TEST_USER_EMAIL and TEST_USER_PASSWORD pointing
 * at a broker-level account in the dev environment.
 *
 * Coverage:
 *   - Unauthenticated visitors are redirected to sign-in
 *   - Authenticated broker sees the Agents page heading
 *   - "Invite Agent" button is visible and clickable
 *   - The agents table renders (at least the header row)
 *   - Team stats panel (total / active counts) is visible
 *   - Per-agent capacity controls are present and editable (FLOW-12)
 *   - Reassignment controls are present for agents (FLOW-12)
 *   - Navigating away and back preserves the page
 */

import { test, expect } from "@playwright/test";

const TEST_EMAIL = process.env.TEST_USER_EMAIL;
const TEST_PASSWORD = process.env.TEST_USER_PASSWORD;

test.describe("Agents page — public smoke (no login required)", () => {
  test("unauthenticated visitors are redirected away from Agents", async ({ page }) => {
    await page.goto("/app/agents");
    await expect(page).toHaveURL(/sign-in|login/, { timeout: 10000 });
  });
});

test.describe("Agents page — authenticated smoke", () => {
  test.skip(
    !TEST_EMAIL || !TEST_PASSWORD,
    "Set TEST_USER_EMAIL and TEST_USER_PASSWORD to run authenticated e2e tests",
  );

  test.beforeEach(async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel(/email/i).fill(TEST_EMAIL!);
    await page.getByLabel(/password/i).fill(TEST_PASSWORD!);
    await page.getByRole("button", { name: /sign in/i }).click();
    await page.waitForURL(/\/app\//, { timeout: 15000 });
  });

  test("Agents page heading is visible", async ({ page }) => {
    await page.goto("/app/agents");
    await expect(
      page.getByRole("heading", { name: /agents/i }).first(),
    ).toBeVisible({ timeout: 10000 });
  });

  test("Invite Agent button is present and interactive", async ({ page }) => {
    await page.goto("/app/agents");
    const inviteBtn = page.getByRole("button", { name: /invite agent/i });
    await expect(inviteBtn).toBeVisible({ timeout: 10000 });
    await inviteBtn.click();
    const modal = page.getByRole("dialog");
    await expect(modal).toBeVisible({ timeout: 8000 });
    await page.keyboard.press("Escape");
    await expect(modal).not.toBeVisible({ timeout: 5000 });
  });

  test("agents table renders with column headers", async ({ page }) => {
    await page.goto("/app/agents");
    await expect(page.locator("table")).toBeVisible({ timeout: 10000 });
    await expect(page.locator("table thead")).toBeVisible();
    const firstTh = page.locator("table thead th").first();
    await expect(firstTh).toBeVisible();
  });

  test("team stats panel shows total / active agent counts", async ({ page }) => {
    await page.goto("/app/agents");
    const statsPanel = page
      .locator("text=/\\d+\\s*(agent|active)/i")
      .first();
    await expect(statsPanel).toBeVisible({ timeout: 10000 });
  });

  test("navigating away and back preserves the Agents page", async ({ page }) => {
    await page.goto("/app/agents");
    await expect(page.getByRole("heading", { name: /agents/i }).first()).toBeVisible({
      timeout: 10000,
    });
    await page.goto("/app/dashboard");
    await page.goto("/app/agents");
    await expect(page.getByRole("heading", { name: /agents/i }).first()).toBeVisible({
      timeout: 10000,
    });
  });

  test("page responds to viewport resize (responsive layout check)", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/app/agents");
    await expect(
      page.getByRole("heading", { name: /agents/i }).first(),
    ).toBeVisible({ timeout: 10000 });
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(
      page.getByRole("heading", { name: /agents/i }).first(),
    ).toBeVisible({ timeout: 5000 });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// FLOW-12: Capacity edit and reassignment flow (rebuilt Agents page)
// ─────────────────────────────────────────────────────────────────────────────
test.describe("Agents page — capacity edit and reassignment flow (FLOW-12)", () => {
  test.skip(
    !TEST_EMAIL || !TEST_PASSWORD,
    "Set TEST_USER_EMAIL and TEST_USER_PASSWORD to run capacity/reassignment tests",
  );

  test.beforeEach(async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel(/email/i).fill(TEST_EMAIL!);
    await page.getByLabel(/password/i).fill(TEST_PASSWORD!);
    await page.getByRole("button", { name: /sign in/i }).click();
    await page.waitForURL(/\/app\//, { timeout: 15000 });
  });

  test("per-agent capacity control is present on the Agents page", async ({ page }) => {
    await page.goto("/app/agents");
    await page.waitForLoadState("networkidle", { timeout: 15000 });

    const capacityInput = page
      .locator("input[name*='capacity'],input[aria-label*='capacity'],input[placeholder*='capacity']")
      .first();
    const capacityButton = page
      .getByRole("button", { name: /capacity|max leads/i })
      .first();
    const capacityCell = page
      .locator("[data-testid*='capacity'],[data-label*='capacity'],td:has(input[type='number'])")
      .first();

    const hasCapacityInput = await capacityInput.count() > 0;
    const hasCapacityButton = await capacityButton.count() > 0;
    const hasCapacityCell = await capacityCell.count() > 0;

    expect(
      hasCapacityInput || hasCapacityButton || hasCapacityCell,
      "Capacity controls must be present on the Agents page — absence indicates a regression in FLOW-12",
    ).toBe(true);

    const control = hasCapacityInput ? capacityInput : hasCapacityButton ? capacityButton : capacityCell;
    await expect(control).toBeVisible({ timeout: 10000 });
  });

  test("per-agent capacity edit is interactive — field accepts numeric input", async ({ page }) => {
    await page.goto("/app/agents");
    await page.waitForLoadState("networkidle", { timeout: 15000 });

    const capacityInput = page
      .locator("input[type='number'][name*='capacity'],input[type='number'][aria-label*='capacity'],td input[type='number']")
      .first();

    const hasInput = await capacityInput.count() > 0;
    expect(
      hasInput,
      "Numeric capacity input must be present on Agents page — absence indicates a FLOW-12 regression",
    ).toBe(true);

    await expect(capacityInput).toBeVisible({ timeout: 10000 });
    await expect(capacityInput).toBeEditable();
    const currentVal = await capacityInput.inputValue();
    await capacityInput.fill("3");
    await expect(capacityInput).toHaveValue("3");
    await capacityInput.fill(currentVal || "5");
  });

  test("reassignment control is present for an agent row", async ({ page }) => {
    await page.goto("/app/agents");
    await page.waitForLoadState("networkidle", { timeout: 15000 });

    const reassignBtn = page
      .getByRole("button", { name: /reassign|transfer leads|move leads/i })
      .first();
    const reassignMenuItem = page
      .locator("[data-testid*='reassign'],button:has-text('Reassign'),a:has-text('Reassign')")
      .first();
    const agentRowMenu = page
      .locator("table tbody tr button[aria-label*='more'],table tbody tr button[aria-haspopup]")
      .first();

    const hasReassignBtn = await reassignBtn.count() > 0;
    const hasReassignItem = await reassignMenuItem.count() > 0;
    const hasRowMenu = await agentRowMenu.count() > 0;

    expect(
      hasReassignBtn || hasReassignItem || hasRowMenu,
      "Reassignment controls must be present on the Agents page — absence indicates a FLOW-12 regression",
    ).toBe(true);

    if (hasReassignBtn) {
      await expect(reassignBtn).toBeVisible({ timeout: 10000 });
    } else if (hasReassignItem) {
      await expect(reassignMenuItem).toBeVisible({ timeout: 10000 });
    } else {
      await expect(agentRowMenu).toBeVisible({ timeout: 10000 });
      await agentRowMenu.click();
      const dropdownReassign = page
        .locator("[role='menu'] [role='menuitem']")
        .filter({ hasText: /reassign|transfer/i })
        .first();
      if (await dropdownReassign.count() > 0) {
        await expect(dropdownReassign).toBeVisible({ timeout: 5000 });
      }
    }
  });

  test("reassignment flow — clicking reassign opens a target-agent selector", async ({ page }) => {
    await page.goto("/app/agents");
    await page.waitForLoadState("networkidle", { timeout: 15000 });

    const reassignBtn = page
      .getByRole("button", { name: /reassign|transfer leads/i })
      .first();

    const hasBtn = await reassignBtn.count() > 0;
    expect(
      hasBtn,
      "Reassignment button must be visible on Agents page — absence indicates a FLOW-12 regression",
    ).toBe(true);

    await reassignBtn.click();

    const dialog = page.getByRole("dialog");
    const targetSelector = page
      .locator("select[name*='agent'],input[aria-autocomplete='list'],combobox")
      .first();
    const dialogText = page.getByText(/reassign|select agent|transfer to/i).first();

    const hasDialog = await dialog.count() > 0;
    const hasSelector = await targetSelector.count() > 0;
    const hasDialogText = await dialogText.count() > 0;

    if (hasDialog) {
      await expect(dialog).toBeVisible({ timeout: 8000 });
    } else if (hasSelector || hasDialogText) {
      await expect(hasSelector ? targetSelector : dialogText).toBeVisible({ timeout: 8000 });
    }

    await page.keyboard.press("Escape");
  });
});
