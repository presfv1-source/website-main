import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(async (): Promise<any> => null),
  cookieSet: vi.fn(),
  cookieDelete: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ getSession: () => mocks.getSession() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ set: mocks.cookieSet, delete: mocks.cookieDelete }),
}));

import { POST } from "@/app/api/demo/state/route";

function req(body: unknown): Request {
  return new Request("http://test.local/api/demo/state", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/demo/state", () => {
  beforeEach(() => {
    mocks.getSession.mockReset().mockResolvedValue(null);
    mocks.cookieSet.mockReset();
    mocks.cookieDelete.mockReset();
  });

  it("rejects unauthenticated requests with 401", async () => {
    mocks.getSession.mockResolvedValue(null);
    const res = await POST(req({ enabled: true }) as any);
    expect(res.status).toBe(401);
    expect(mocks.cookieSet).not.toHaveBeenCalled();
  });

  it("rejects non-owner roles with 403", async () => {
    mocks.getSession.mockResolvedValue({ userId: "u1", role: "agent" });
    const res = await POST(req({ enabled: true }) as any);
    expect(res.status).toBe(403);
    expect(mocks.cookieSet).not.toHaveBeenCalled();
  });

  it("sets the lh_demo cookie when an owner enables demo mode", async () => {
    mocks.getSession.mockResolvedValue({ userId: "u1", role: "owner" });
    const res = await POST(req({ enabled: true }) as any);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ success: true, enabled: true });
    expect(mocks.cookieSet).toHaveBeenCalledWith("lh_demo", "true", expect.objectContaining({ httpOnly: true }));
  });

  it("clears the lh_demo cookie when an owner disables demo mode", async () => {
    mocks.getSession.mockResolvedValue({ userId: "u1", role: "owner" });
    const res = await POST(req({ enabled: false }) as any);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ success: true, enabled: false });
    expect(mocks.cookieDelete).toHaveBeenCalledWith("lh_demo");
  });
});
