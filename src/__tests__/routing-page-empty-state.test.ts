/**
 * Regression: the combined Team surface (which now owns the former Routing
 * page's data-loading) must render reliably for every brokerage state (missing
 * brokerage, no rules, no agents) without throwing into the global error
 * boundary. This test renders the server component and asserts that it resolves
 * to a valid React element each time, carrying the routing-tab props.
 *
 * The standalone /app/routing route is now a thin redirect into /app/team; the
 * resilience logic this test guards moved into /app/team/page.tsx.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { isValidElement } from "react";

const mockGetSession = vi.fn();
const mockGetDemoEnabled = vi.fn();
const mockResolveBrokerage = vi.fn();
const mockGetBrokerageById = vi.fn();
const mockGetAgentsForBrokerage = vi.fn();
const mockGetActiveAgents = vi.fn();
const mockCookies = vi.fn(async () => ({
  get: () => undefined,
}));
const mockRedirect = vi.fn((path: string) => {
  throw new Error(`unexpected redirect: ${path}`);
});

vi.mock("next/navigation", () => ({
  redirect: (p: string) => mockRedirect(p),
}));

vi.mock("next/headers", () => ({
  cookies: () => mockCookies(),
}));

vi.mock("@/lib/auth", () => ({
  getSession: () => mockGetSession(),
  getDemoEnabled: () => mockGetDemoEnabled(),
}));

vi.mock("@/lib/demo/data", () => ({
  getDemoAgents: () => [],
}));

vi.mock("@/lib/db/queries", () => ({
  resolveBrokerage: (...a: unknown[]) => mockResolveBrokerage(...a),
  getBrokerageById: (...a: unknown[]) => mockGetBrokerageById(...a),
  getAgentsForBrokerage: (...a: unknown[]) => mockGetAgentsForBrokerage(...a),
}));

// The Lead Routing tab now sources its rotation list from the engine's own
// selection path (getActiveAgents) so the UI shows exactly the deduped,
// owner-excluded, active rows the round-robin engine would route to. Mock it so
// the page test stays isolated from the real DB.
vi.mock("@/lib/pipeline/routing", () => ({
  getActiveAgents: (...a: unknown[]) => mockGetActiveAgents(...a),
}));

// Avoid pulling the client component graph into the test (it imports
// framer-motion, dnd-kit, etc.). We only need to assert the server page renders
// without throwing and forwards the expected routing-tab props.
vi.mock("@/app/app/team/TeamPageContent", () => ({
  TeamPageContent: (props: unknown) => ({ type: "div", props, key: null }),
}));

async function loadPage() {
  const mod = await import("@/app/app/team/page");
  return mod.default;
}

const NO_SEARCH_PARAMS = Promise.resolve({});

describe("Team page resilience (combined Agents + Lead Routing)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetSession.mockResolvedValue({
      userId: "clerk-1",
      email: "owner@example.com",
      role: "owner",
      effectiveRole: "owner",
      platformRole: null,
      brokerageId: "brok-1",
    });
    mockGetDemoEnabled.mockResolvedValue(false);
    mockGetBrokerageById.mockResolvedValue({ id: "brok-1" });
    mockResolveBrokerage.mockResolvedValue({ id: "brok-1" });
    mockGetAgentsForBrokerage.mockResolvedValue([]);
    mockGetActiveAgents.mockResolvedValue([]);
  });

  it("renders when the brokerage cannot be resolved", async () => {
    mockGetSession.mockResolvedValue({
      userId: "clerk-x",
      email: "owner@example.com",
      role: "owner",
      effectiveRole: "owner",
      platformRole: null,
      brokerageId: null,
    });
    mockResolveBrokerage.mockRejectedValue(new Error("db down"));

    const Page = await loadPage();
    const result = await Page({ searchParams: NO_SEARCH_PARAMS });
    expect(isValidElement(result)).toBe(true);
    // No agents should have been fetched because no brokerage was resolved
    expect(mockGetAgentsForBrokerage).not.toHaveBeenCalled();
    const props = (result as {
      props: { hasBrokerage: boolean; agentsForRoutingTab: unknown[]; dbFetchError: boolean };
    }).props;
    expect(props.hasBrokerage).toBe(false);
    expect(props.agentsForRoutingTab).toEqual([]);
    // A thrown resolver is a real fetch failure → error state, preserving the
    // former /app/agents semantics (not a misleading empty state).
    expect(props.dbFetchError).toBe(true);
  });

  it("renders when the brokerage exists but has zero rules", async () => {
    // No rules are loaded server-side; the page just passes empty agents.
    mockGetAgentsForBrokerage.mockResolvedValue([]);
    const Page = await loadPage();
    const result = await Page({ searchParams: NO_SEARCH_PARAMS });
    expect(isValidElement(result)).toBe(true);
    const props = (result as { props: { hasBrokerage: boolean; agentsForRoutingTab: unknown[] } }).props;
    expect(props.hasBrokerage).toBe(true);
    expect(props.agentsForRoutingTab).toEqual([]);
  });

  it("renders when the brokerage has agents but no routing rules yet", async () => {
    mockGetAgentsForBrokerage.mockResolvedValue([
      {
        id: "u1",
        name: "Sam Agent",
        email: "sam@example.com",
        phone: "555",
        isActive: true,
        role: "agent",
        routingWeight: 5,
      },
    ]);
    // The rotation list comes from the engine's selection path. Its shape
    // mirrors getActiveAgents (already deduped, owner-excluded, active-only).
    mockGetActiveAgents.mockResolvedValue([
      { id: "u1", name: "Sam Agent", email: "sam@example.com", routingWeight: 5 },
    ]);
    const Page = await loadPage();
    const result = await Page({ searchParams: NO_SEARCH_PARAMS });
    expect(isValidElement(result)).toBe(true);
    const props = (result as { props: { hasBrokerage: boolean; agentsForRoutingTab: unknown[] } }).props;
    expect(props.hasBrokerage).toBe(true);
    expect(Array.isArray(props.agentsForRoutingTab) && props.agentsForRoutingTab.length).toBe(1);
  });

  it("forwards exactly the engine's survivor row for a duplicated identity", async () => {
    // The Agents tab still lists both raw rows (data cleanup is out of scope),
    // but the rotation list must show only the single row the round-robin engine
    // would route to — and rotation-order saves write routingWeight to THAT row.
    mockGetAgentsForBrokerage.mockResolvedValue([
      { id: "u-keep", name: "Preston", email: "preston@example.com", phone: "", isActive: true, role: "agent", routingWeight: 5 },
      { id: "u-dupe", name: "Preston", email: "Preston@example.com", phone: "", isActive: true, role: "agent", routingWeight: 5 },
    ]);
    // getActiveAgents already collapses the duplicate to its chosen survivor.
    mockGetActiveAgents.mockResolvedValue([
      { id: "u-keep", name: "Preston", email: "preston@example.com", routingWeight: 5 },
    ]);
    const Page = await loadPage();
    const result = await Page({ searchParams: NO_SEARCH_PARAMS });
    const props = (result as { props: { agentsForRoutingTab: Array<{ id: string }> } }).props;
    expect(props.agentsForRoutingTab.map((a) => a.id)).toEqual(["u-keep"]);
  });

  it("renders when the brokerage has zero agents and the agents query throws", async () => {
    mockGetAgentsForBrokerage.mockRejectedValue(new Error("query failed"));
    const Page = await loadPage();
    const result = await Page({ searchParams: NO_SEARCH_PARAMS });
    expect(isValidElement(result)).toBe(true);
    const props = (result as {
      props: { hasBrokerage: boolean; agentsForRoutingTab: unknown[]; dbFetchError: boolean };
    }).props;
    expect(props.hasBrokerage).toBe(true);
    expect(props.agentsForRoutingTab).toEqual([]);
    expect(props.dbFetchError).toBe(true);
  });
});
