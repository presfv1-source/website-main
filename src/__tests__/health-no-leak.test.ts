import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    execute: vi.fn(async () => ({ rows: [{ ok: 1, server_time: "2026-01-01T00:00:00Z" }] })),
  },
}));
vi.mock("drizzle-orm", () => ({ sql: (..._a: unknown[]) => ({}) }));

import { GET } from "@/app/api/health/route";

describe("GET /api/health — no business data leak", () => {
  it("reports DB health but does not expose lead/message/brokerage counts", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("healthy");
    expect(body.checks.database.status).toBe("ok");
    // The public probe must NOT include tenant volume.
    expect(body.checks.counts).toBeUndefined();
    expect(JSON.stringify(body)).not.toMatch(/lead_count|message_count|brokerage_count|"leads"|"brokerages"/);
  });
});
