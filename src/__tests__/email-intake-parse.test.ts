import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockOpenAiCreate = vi.hoisted(() => vi.fn());

vi.mock("openai", () => ({
  default: class MockOpenAI {
    chat = {
      completions: {
        create: mockOpenAiCreate,
      },
    };
  },
}));

import { detectPortal, parseEmailLead } from "@/lib/email-intake/parse";
import { emailLeadToNormalizedInput } from "@/lib/email-intake/adapter";

describe("email intake portal parsing", () => {
  beforeEach(() => {
    mockOpenAiCreate.mockReset();
    process.env.OPENAI_API_KEY = "";
  });

  it("detects known real-estate portals", () => {
    expect(detectPortal("alerts@zillow.com", "New Zillow contact")).toBe("zillow");
    expect(detectPortal("noreply@realtor.com", "New lead")).toBe("realtor");
    expect(detectPortal("leads@homes.com", "Homes.com inquiry")).toBe("homescom");
    expect(detectPortal("agent@example.com", "Website lead")).toBe("generic");
  });

  it("parses Zillow fields with consent left outside the parser", async () => {
    const parsed = await parseEmailLead({
      from: "Zillow <alerts@zillow.com>",
      subject: "New Zillow Premier Agent inquiry",
      text: [
        "Name: Sarah Miller",
        "Phone: (409) 555-1234",
        "Email: sarah@example.com",
        "Property: 123 Lake View Dr, Katy, TX",
        "Price: $525,000",
        "Message: I would like to tour this home this weekend.",
        "https://www.zillow.com/homedetails/123",
      ].join("\n"),
    });

    expect(parsed.portal).toBe("zillow");
    expect(parsed.name).toBe("Sarah Miller");
    expect(parsed.phone).toBe("+14095551234");
    expect(parsed.email).toBe("sarah@example.com");
    expect(parsed.sourceDetail).toBe("email:zillow:v1");
  });

  it("uses mocked AI fallback and stamps the warning", async () => {
    process.env.OPENAI_API_KEY = "sk-test";
    mockOpenAiCreate.mockResolvedValue({
      choices: [
        {
          message: {
            content: JSON.stringify({
              name: "Jamie Buyer",
              phone: "+14155550123",
              email: "jamie@example.com",
              propertyAddress: "88 Oak St",
              listingUrl: null,
              price: "$700k",
              message: "Interested soon",
              intent: "buying",
            }),
          },
        },
      ],
    });

    const parsed = await parseEmailLead({
      from: "unknown@example.com",
      subject: "Lead",
      text: "A messy forwarded lead with no labels.",
    });

    expect(parsed.name).toBe("Jamie Buyer");
    expect(parsed.phone).toBe("+14155550123");
    expect(parsed.warnings).toContain("email_parsed_by_ai");
  });
});

describe("email intake adapter", () => {
  it("does not fabricate consent for email leads", () => {
    const input = emailLeadToNormalizedInput({
      brokerageId: "brk_1",
      emailId: "email_1",
      triggerAi: true,
      parsed: {
        portal: "realtor",
        name: "Alex Lead",
        phone: "+14095550111",
        email: "alex@example.com",
        sourceDetail: "email:realtor:v1",
        warnings: [],
      },
    });

    expect(input.source).toBe("realtor");
    expect(input.triggerAi).toBe(true);
    expect(input.consentStatus).toBeUndefined();
    expect(input.consentSource).toBeUndefined();
  });

  it("creates a non-sendable missing-phone lead payload", () => {
    const input = emailLeadToNormalizedInput({
      brokerageId: "brk_1",
      emailId: "email_2",
      triggerAi: true,
      parsed: {
        portal: "generic",
        name: "No Phone",
        email: "nophone@example.com",
        sourceDetail: "email:generic:v1",
        warnings: [],
      },
    });

    expect(input.source).toBe("email");
    expect(input.phone).toMatch(/^missing-[a-f0-9]{12}$/);
    expect(input.triggerAi).toBe(false);
    expect(input.needsActionReason).toBe("missing_phone");
  });
});

describe("email/form intake route boundaries", () => {
  it("fails closed when the Resend inbound signature is missing", async () => {
    const { POST } = await import("@/app/api/webhooks/email-inbound/route");
    const res = await POST(new NextRequest("https://leadhandler.ai/api/webhooks/email-inbound", {
      method: "POST",
      body: JSON.stringify({ data: {} }),
    }));

    expect(res.status).toBe(401);
  });

  it("rejects hosted form posts without server-side SMS consent", async () => {
    const { POST } = await import("@/app/api/intake/[token]/route");
    const res = await POST(
      new NextRequest("https://leadhandler.ai/api/intake/ABC123", {
        method: "POST",
        body: JSON.stringify({ name: "Jane", phone: "+14095550123" }),
        headers: { "content-type": "application/json" },
      }),
      { params: Promise.resolve({ token: "ABC123" }) },
    );

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/consent/i);
  });
});
