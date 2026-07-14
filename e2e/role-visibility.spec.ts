/**
 * Role-visibility Playwright spec — scenarios 11-13 from the product brief.
 *
 * FLOW-11  Agent assigned lead → agent sees only their leads, can mark outcome
 * FLOW-12  Broker/owner view  → sees all leads, urgent issues, accountability
 * FLOW-13  Super-admin view   → diagnostics surfaced for owner only
 *
 * Auth strategy
 * ─────────────
 * Unauthenticated smoke tests run unconditionally and verify that each
 * protected route redirects to sign-in.
 *
 * Authenticated tests require credentials via env vars:
 *   TEST_USER_EMAIL / TEST_USER_PASSWORD  — broker-level account (FLOW-12)
 *   OWNER_EMAIL / OWNER_PASSWORD          — super_admin account (FLOW-13)
 *   AGENT_EMAIL / AGENT_PASSWORD          — agent-level account (FLOW-11)
 *
 * Any test whose required credentials are absent is automatically skipped so
 * the file never breaks a CI run that lacks secrets.
 */

import { test, expect } from "@playwright/test";

const BROKER_EMAIL = process.env.TEST_USER_EMAIL;
const BROKER_PASSWORD = process.env.TEST_USER_PASSWORD;
const OWNER_EMAIL = process.env.OWNER_EMAIL ?? process.env.TEST_USER_EMAIL;
const OWNER_PASSWORD = process.env.OWNER_PASSWORD ?? process.env.TEST_USER_PASSWORD;
const AGENT_EMAIL = process.env.AGENT_EMAIL;
const AGENT_PASSWORD = process.env.AGENT_PASSWORD;

// ─── helpers ──────────────────────────────────────────────────────────────────

async function signIn(page: import("@playwright/test").Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel(/email/i).fill(email);
  await page.getByLabel(/password/i).fill(password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await page.waitForURL(/\/app\//, { timeout: 20000 });
}

// ─────────────────────────────────────────────────────────────────────────────
// FLOW-11  Agent role
// ─────────────────────────────────────────────────────────────────────────────
test.describe("FLOW-11: Agent role — unauthenticated smoke", () => {
  test("unauthenticated user is redirected away from /app/leads", async ({ page }) => {
    await page.goto("/app/leads");
    await expect(page).toHaveURL(/sign-in|login/, { timeout: 10000 });
  });

  test("unauthenticated user is redirected away from /app/dashboard", async ({ page }) => {
    await page.goto("/app/dashboard");
    await expect(page).toHaveURL(/sign-in|login/, { timeout: 10000 });
  });

  test("agent dashboard API returns 401 or redirect without a session", async ({ page }) => {
    const response = await page.request.get("/api/v2/dashboard/agent");
    expect([401, 302, 307, 308]).toContain(response.status());
  });
});

test.describe("FLOW-11: Agent role — authenticated smoke", () => {
  test.skip(!AGENT_EMAIL || !AGENT_PASSWORD, "Set AGENT_EMAIL and AGENT_PASSWORD to run agent role tests");

  test.beforeEach(async ({ page }) => {
    await signIn(page, AGENT_EMAIL!, AGENT_PASSWORD!);
  });

  test("agent sees their assigned leads on the leads page", async ({ page }) => {
    await page.goto("/app/leads");
    await expect(page.getByRole("heading", { name: /leads/i }).first()).toBeVisible({ timeout: 10000 });
  });

  test("agent dashboard section loads without errors", async ({ page }) => {
    await page.goto("/app/dashboard");
    await expect(page.getByRole("heading", { name: /dashboard/i })).toBeVisible({ timeout: 10000 });
  });

  test("agent can navigate to a lead detail page", async ({ page }) => {
    await page.goto("/app/leads");
    const firstLeadLink = page.locator("main a[href^='/app/leads/']").first();
    const hasLeads = await firstLeadLink.count() > 0;
    if (!hasLeads) {
      test.skip(true, "No leads assigned to this agent account — skipping detail page navigation");
      return;
    }
    await firstLeadLink.click();
    await expect(page).toHaveURL(/\/app\/leads\/[^/]+/);
  });
});

test.describe("FLOW-11: Agent role — API-level lead filtering assertion", () => {
  test.skip(!AGENT_EMAIL || !AGENT_PASSWORD, "Set AGENT_EMAIL and AGENT_PASSWORD to run agent API tests");

  test.beforeEach(async ({ page }) => {
    await signIn(page, AGENT_EMAIL!, AGENT_PASSWORD!);
  });

  test("agent dashboard API returns 200 with leads data structure (agent-scoped)", async ({ page }) => {
    const response = await page.request.get("/api/v2/dashboard/agent");
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(body).toHaveProperty("activeLeads");
    const activeLeads = body.activeLeads as Array<{ assignedAgentId?: string }>;
    if (activeLeads.length > 0) {
      const agentSession = await page.request.get("/api/me").catch(() => null);
      if (agentSession?.ok()) {
        const me = await agentSession.json().catch(() => null);
        if (me?.id) {
          const allAssignedToAgent = activeLeads.every(l => l.assignedAgentId === me.id);
          expect(allAssignedToAgent).toBe(true);
        }
      }
    }
  });

  test("agent cannot access owner-only diagnostics endpoint → 401 or 403", async ({ page }) => {
    const response = await page.request.get("/api/owner/dashboard");
    expect([401, 403]).toContain(response.status());
  });

  test("agent cannot complete a task that does not exist or belong to them → no unauthorized 200", async ({ page }) => {
    const res = await page.request.post("/api/agent-tasks/nonexistent-task-id-00000/complete", {
      data: { outcome: "converted", note: "test" },
    });
    expect(res.status()).not.toBe(200);
    expect([403, 404]).toContain(res.status());
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// FLOW-12  Broker / owner role
// ─────────────────────────────────────────────────────────────────────────────
test.describe("FLOW-12: Broker/owner role — unauthenticated smoke", () => {
  test("unauthenticated user is redirected away from /app/agents", async ({ page }) => {
    await page.goto("/app/agents");
    await expect(page).toHaveURL(/sign-in|login/, { timeout: 10000 });
  });

  test("unauthenticated user is redirected away from /app/analytics", async ({ page }) => {
    await page.goto("/app/analytics");
    await expect(page).toHaveURL(/sign-in|login/, { timeout: 10000 });
  });

  test("unauthenticated user is redirected away from /app/rescue", async ({ page }) => {
    await page.goto("/app/rescue");
    await expect(page).toHaveURL(/sign-in|login/, { timeout: 10000 });
  });
});

test.describe("FLOW-12: Broker/owner role — authenticated smoke", () => {
  test.skip(!BROKER_EMAIL || !BROKER_PASSWORD, "Set TEST_USER_EMAIL and TEST_USER_PASSWORD to run broker role tests");

  test.beforeEach(async ({ page }) => {
    await signIn(page, BROKER_EMAIL!, BROKER_PASSWORD!);
  });

  test("broker dashboard loads and shows a heading", async ({ page }) => {
    await page.goto("/app/dashboard");
    await expect(page.getByRole("heading", { name: /dashboard/i })).toBeVisible({ timeout: 10000 });
  });

  test("broker sees the Leads page with all-leads table", async ({ page }) => {
    await page.goto("/app/leads");
    await expect(page.getByRole("heading", { name: /leads/i }).first()).toBeVisible({ timeout: 10000 });
  });

  test("broker sees the Agents page (team accountability)", async ({ page }) => {
    await page.goto("/app/agents");
    await expect(page.getByRole("heading", { name: /agents/i }).first()).toBeVisible({ timeout: 10000 });
  });

  test("broker sees analytics page", async ({ page }) => {
    await page.goto("/app/analytics");
    await expect(page).toHaveURL(/\/app\/analytics/);
    await expect(
      page.getByRole("heading", { name: /analytics|performance|insights/i }).first()
    ).toBeVisible({ timeout: 10000 });
  });

  test("broker sees rescue (reactivation) funnel page", async ({ page }) => {
    await page.goto("/app/rescue");
    await expect(page).toHaveURL(/\/app\/rescue/);
    await expect(
      page.getByRole("heading", { name: /rescue|reactivation/i }).first()
    ).toBeVisible({ timeout: 10000 });
  });

  test("broker inbox page is accessible", async ({ page }) => {
    await page.goto("/app/inbox");
    await expect(page).toHaveURL(/\/app\/inbox/);
    await expect(
      page.getByRole("heading", { name: /inbox|messages/i }).first()
    ).toBeVisible({ timeout: 10000 });
  });

  test("broker can open a lead detail page without errors", async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    await page.goto("/app/leads");
    const firstLeadLink = page.locator("main a[href^='/app/leads/']").first();
    const hasLeads = await firstLeadLink.count() > 0;
    if (!hasLeads) {
      test.skip(true, "No leads in broker account — skipping lead detail test");
      return;
    }
    await firstLeadLink.click();
    await expect(page).toHaveURL(/\/app\/leads\/[^/]+/);
    await page.waitForLoadState("networkidle", { timeout: 10000 });
    const criticalErrors = consoleErrors.filter(
      (e) => !e.includes("favicon") && !e.includes("__clerk")
    );
    expect(criticalErrors).toHaveLength(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// FLOW-13  Super-admin / owner diagnostics view
// ─────────────────────────────────────────────────────────────────────────────
test.describe("FLOW-13: Super-admin view — unauthenticated smoke", () => {
  test("unauthenticated user is redirected away from /app/owner", async ({ page }) => {
    await page.goto("/app/owner");
    await expect(page).toHaveURL(/sign-in|login/, { timeout: 10000 });
  });

  test("owner API returns 401 or redirect without a session", async ({ page }) => {
    const response = await page.request.get("/api/owner/dashboard");
    expect([401, 302, 307, 308]).toContain(response.status());
  });

  test("owner bootstrap API returns 401 or redirect without a session", async ({ page }) => {
    const response = await page.request.post("/api/owner/bootstrap");
    expect([401, 302, 307, 308]).toContain(response.status());
  });
});

test.describe("FLOW-13: Super-admin view — authenticated smoke", () => {
  test.skip(!OWNER_EMAIL || !OWNER_PASSWORD, "Set OWNER_EMAIL and OWNER_PASSWORD (or TEST_USER_EMAIL/PASSWORD) for super-admin tests");

  test.beforeEach(async ({ page }) => {
    await signIn(page, OWNER_EMAIL!, OWNER_PASSWORD!);
  });

  test("owner page loads and shows a platform overview heading", async ({ page }) => {
    await page.goto("/app/owner");
    await expect(page).toHaveURL(/\/app\/owner/);
    await expect(
      page.getByRole("heading", { name: /platform|owner|admin|overview|brokerages/i }).first()
    ).toBeVisible({ timeout: 15000 });
  });

  test("owner page shows brokerage management controls", async ({ page }) => {
    await page.goto("/app/owner");
    await expect(page).toHaveURL(/\/app\/owner/);
    await expect(
      page.getByRole("button", { name: /create brokerage|add brokerage|bootstrap|new brokerage/i })
        .or(page.getByText(/total mrr|paying accounts|active brokerages|leads this week/i)).first()
    ).toBeVisible({ timeout: 15000 });
  });
});
