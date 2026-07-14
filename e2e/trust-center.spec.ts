/**
 * Trust Center smoke test.
 *
 * Authenticated tests require TEST_USER_EMAIL and TEST_USER_PASSWORD pointing
 * at a broker-level account in the dev environment.
 */

import { test, expect } from "@playwright/test";

const TEST_EMAIL = process.env.TEST_USER_EMAIL;
const TEST_PASSWORD = process.env.TEST_USER_PASSWORD;

const SECTION_IDS = [
  "lead_sources",
  "text_messaging",
  "voice_assistant",
  "team_assignment",
  "follow_up_protection",
  "texting_permission",
  "reports",
];

const LAST_SIM_KEY = "lh.trustCenter.lastSimResult";

test.describe("Trust Center — public smoke (no login required)", () => {
  test("unauthenticated visitors are redirected away from Trust Center", async ({ page }) => {
    await page.goto("/app/settings/trust-center");
    await expect(page).toHaveURL(/sign-in|login/, { timeout: 10000 });
  });
});

test.describe("Trust Center — authenticated smoke", () => {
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

  test("all 7 sections render in the correct order", async ({ page }) => {
    await page.goto("/app/settings/trust-center");
    await expect(page.getByRole("heading", { name: /Trust Center/i })).toBeVisible();

    for (const sectionId of SECTION_IDS) {
      const section = page.locator(`[data-testid="section-${sectionId}"]`);
      await expect(section).toBeVisible({ timeout: 10000 });
    }

    const sectionEls = await page
      .locator("[data-testid^='section-']:not([data-testid^='section-status-'])")
      .all();
    const orderedIds = await Promise.all(
      sectionEls.map((el) => el.getAttribute("data-testid")),
    );
    expect(orderedIds).toEqual(SECTION_IDS.map((id) => `section-${id}`));
  });

  test("compliance card renders numeric metrics that match the compliance API values", async ({
    page,
  }) => {
    await page.goto("/app/settings/trust-center");
    const complianceCard = page.locator("[data-testid='compliance-card']");
    await expect(complianceCard).toBeVisible({ timeout: 10000 });

    await expect(complianceCard.getByText(/Opt-outs/i)).toBeVisible();
    await expect(complianceCard.getByText(/Blocked sends/i)).toBeVisible();
    await expect(complianceCard.getByText(/STOP keywords/i)).toBeVisible();

    const apiResp = await page.request.get("/api/trust-center/compliance", {
      headers: { Accept: "application/json" },
    });
    expect(apiResp.ok()).toBe(true);
    const json = await apiResp.json();
    expect(json.success).toBe(true);
    const { optedOut30Days, optedOut90Days, gateBlocked30Days, stopKeywords30Days } =
      json.data as {
        optedOut30Days: number;
        optedOut90Days: number;
        gateBlocked30Days: number;
        stopKeywords30Days: number;
      };

    expect(typeof optedOut30Days).toBe("number");
    expect(typeof optedOut90Days).toBe("number");
    expect(typeof gateBlocked30Days).toBe("number");
    expect(typeof stopKeywords30Days).toBe("number");

    await expect(complianceCard.getByText(String(optedOut30Days))).toBeVisible({ timeout: 5000 });
    await expect(complianceCard.getByText(String(gateBlocked30Days))).toBeVisible({
      timeout: 5000,
    });
    await expect(complianceCard.getByText(String(stopKeywords30Days))).toBeVisible({
      timeout: 5000,
    });
  });

  test("test activity panel renders in Reports section and shows Run button", async ({
    page,
  }) => {
    await page.goto("/app/settings/trust-center");
    await expect(page.locator("[data-testid='section-reports']")).toBeVisible({ timeout: 10000 });
    const testPanel = page.locator("[data-testid='test-activity-panel']");
    await expect(testPanel).toBeVisible({ timeout: 10000 });
    await expect(testPanel.getByRole("button", { name: /Run a test lead/i })).toBeVisible();
  });

  test("simulator result persists across page reload via localStorage", async ({ page }) => {
    await page.goto("/app/settings/trust-center");
    await page.waitForSelector("[data-testid='section-reports']", { timeout: 10000 });

    const fakeResult = {
      leadId: "aaaabbbb-0000-0000-0000-000000000001",
      phone: "+15005550123",
      timeline: [
        { step: "lead_seeded", at: new Date().toISOString(), detail: "Test lead seeded." },
        { step: "slot_selected", at: new Date().toISOString(), detail: "Pipeline ok." },
      ],
      pipelineResult: { success: true },
      task: {
        id: "t-001",
        taskType: "follow_up",
        agentId: null,
        deadline: null,
        escalationAt: null,
        status: "pending",
      },
      savedAt: new Date().toISOString(),
    };

    await page.evaluate(
      ({ key, value }) => localStorage.setItem(key, value),
      { key: LAST_SIM_KEY, value: JSON.stringify(fakeResult) },
    );

    await page.goto("/app/settings/trust-center");
    await page.waitForSelector("[data-testid='section-reports']", { timeout: 10000 });

    const testPanel = page.locator("[data-testid='test-activity-panel']");
    await expect(testPanel).toBeVisible({ timeout: 10000 });
    await expect(testPanel.getByText(/aaaabbbb/)).toBeVisible({ timeout: 5000 });
  });

  test("score ring and readiness summary are visible", async ({ page }) => {
    await page.goto("/app/settings/trust-center");
    await expect(page.getByText(/readiness/i)).toBeVisible({ timeout: 10000 });
    await expect(page.getByText(/Launch Readiness/i)).toBeVisible();
  });
});
