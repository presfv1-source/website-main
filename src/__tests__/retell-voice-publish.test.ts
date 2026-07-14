import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/env.mjs", () => ({
  env: {
    server: {
      RETELL_AGENT_ID: "agent_test",
      RETELL_CUSTOM_LLM_AGENT_ID: "",
    },
    client: {},
  },
}));

const retellMock = {
  agent: {
    retrieve: vi.fn(),
    update: vi.fn(),
    publish: vi.fn(),
  },
};

vi.mock("@/lib/retell", () => ({
  getRetellClient: () => retellMock,
}));

vi.mock("@/lib/auth", () => ({
  getSession: async () => ({ userId: "u_1", email: "admin@example.com" }),
}));

vi.mock("@/lib/guards", () => ({
  requireRole: () => null,
  requireSuperAdmin: () => null,
  isSuperAdmin: () => true,
}));

import { PATCH } from "@/app/api/v2/retell/voice/route";
import { NextRequest } from "next/server";

function makeReq(body: unknown) {
  return new NextRequest("http://test.local/api/v2/retell/voice", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("PATCH /api/v2/retell/voice — publish resilience", () => {
  beforeEach(() => {
    retellMock.agent.retrieve.mockReset();
    retellMock.agent.update.mockReset();
    retellMock.agent.publish.mockReset();
  });

  it("returns success when publish throws empty-body JSON SyntaxError (Retell SDK quirk)", async () => {
    retellMock.agent.retrieve
      .mockResolvedValueOnce({ voice_id: "old_voice", version: 1 })
      .mockResolvedValueOnce({ voice_id: "new_voice", version: 2 });
    retellMock.agent.update.mockResolvedValue({});
    retellMock.agent.publish.mockRejectedValue(
      new SyntaxError("Unexpected end of JSON input")
    );

    const res = await PATCH(makeReq({ voice_id: "new_voice" }));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data.currentVoiceId).toBe("new_voice");
    expect(body.data.unchanged).toBe(false);
    expect(retellMock.agent.update).toHaveBeenCalledWith("agent_test", {
      voice_id: "new_voice",
    });
    expect(retellMock.agent.publish).toHaveBeenCalled();
  });

  it("still returns success when publish fails for a non-SyntaxError reason (best-effort)", async () => {
    retellMock.agent.retrieve
      .mockResolvedValueOnce({ voice_id: "old_voice", version: 1 })
      .mockResolvedValueOnce({ voice_id: "new_voice", version: 2 });
    retellMock.agent.update.mockResolvedValue({});
    retellMock.agent.publish.mockRejectedValue(new Error("network blip"));

    const res = await PATCH(makeReq({ voice_id: "new_voice" }));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data.currentVoiceId).toBe("new_voice");
  });

  it("returns 500 when agent.update itself fails (real error is not swallowed)", async () => {
    retellMock.agent.retrieve.mockResolvedValueOnce({
      voice_id: "old_voice",
      version: 1,
    });
    retellMock.agent.update.mockRejectedValue(new Error("update failed"));

    const res = await PATCH(makeReq({ voice_id: "new_voice" }));
    const body = await res.json();
    expect(res.status).toBe(500);
    expect(body.success).toBe(false);
  });
});
