import OpenAI from "openai";
import { validatePhoneNumber } from "@/lib/phone-validation";

export type EmailPortal = "zillow" | "realtor" | "homescom" | "generic";

export interface EmailLeadParseInput {
  from?: string | null;
  subject?: string | null;
  text?: string | null;
  html?: string | null;
}

export interface ParsedEmailLead {
  portal: EmailPortal;
  name?: string;
  phone?: string;
  email?: string;
  propertyAddress?: string;
  listingUrl?: string;
  price?: string;
  message?: string;
  intent?: string;
  sourceDetail: string;
  warnings: string[];
}

const PORTAL_VERSION: Record<EmailPortal, string> = {
  zillow: "email:zillow:v1",
  realtor: "email:realtor:v1",
  homescom: "email:homescom:v1",
  generic: "email:generic:v1",
};

export function detectPortal(from?: string | null, subject?: string | null): EmailPortal {
  const haystack = `${from ?? ""} ${subject ?? ""}`.toLowerCase();
  if (haystack.includes("zillow")) return "zillow";
  if (haystack.includes("realtor.com") || haystack.includes("realtor ")) return "realtor";
  if (haystack.includes("homes.com") || haystack.includes("homescom")) return "homescom";
  return "generic";
}

export function stripHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/gi, '"');
}

function bodyText(input: EmailLeadParseInput): string {
  return normalizeText(input.text || stripHtml(input.html || ""));
}

function normalizeText(value: string): string {
  return value
    .replace(/\r/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function firstMatch(text: string, patterns: RegExp[]): string | undefined {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    const value = match?.[1]?.trim();
    if (value) return cleanupValue(value);
  }
  return undefined;
}

function cleanupValue(value: string): string {
  return value
    .replace(/\s+/g, " ")
    .replace(/^[-:|]+/, "")
    .replace(/[-:|]+$/, "")
    .trim();
}

function extractEmail(text: string): string | undefined {
  const match = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  return match?.[0]?.trim().toLowerCase();
}

function extractPhone(text: string): string | undefined {
  const match = text.match(/(?:\+?1[\s.-]?)?(?:\(?[2-9]\d{2}\)?[\s.-]?)\d{3}[\s.-]?\d{4}/);
  if (!match) return undefined;
  const validation = validatePhoneNumber(match[0]);
  return validation.valid ? validation.normalized : undefined;
}

function extractUrl(text: string, portal: EmailPortal): string | undefined {
  const urls = text.match(/https?:\/\/[^\s<>"')]+/gi) ?? [];
  if (portal === "generic") return urls[0];
  const portalNeedle =
    portal === "zillow" ? "zillow" :
    portal === "realtor" ? "realtor" :
    "homes.com";
  return urls.find((url) => url.toLowerCase().includes(portalNeedle)) ?? urls[0];
}

function parseDeterministic(input: EmailLeadParseInput): ParsedEmailLead {
  const portal = detectPortal(input.from, input.subject);
  const text = bodyText(input);
  const line = String.raw`([^\n]+)`;

  const name = firstMatch(text, [
    new RegExp(String.raw`(?:Lead|Contact|Name|Buyer|Seller)\s*(?:name)?\s*:\s*${line}`, "i"),
    new RegExp(String.raw`(?:New inquiry from|New lead from|Message from)\s+${line}`, "i"),
  ]);
  const phone =
    firstMatch(text, [
      new RegExp(String.raw`(?:Phone|Mobile|Cell)\s*:\s*${line}`, "i"),
    ])
      ? extractPhone(firstMatch(text, [new RegExp(String.raw`(?:Phone|Mobile|Cell)\s*:\s*${line}`, "i")]) ?? "")
      : extractPhone(text);
  const email =
    firstMatch(text, [
      new RegExp(String.raw`(?:Email|E-mail)\s*:\s*${line}`, "i"),
    ])?.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0]?.toLowerCase()
    ?? extractEmail(text);

  const propertyAddress = firstMatch(text, [
    new RegExp(String.raw`(?:Property|Listing|Address|Interested in|Inquiry about)\s*:\s*${line}`, "i"),
    new RegExp(String.raw`(?:Home|House)\s*:\s*${line}`, "i"),
  ]);
  const price = firstMatch(text, [
    new RegExp(String.raw`(?:Price|Listing price|Budget)\s*:\s*${line}`, "i"),
  ]);
  const message = firstMatch(text, [
    new RegExp(String.raw`(?:Message|Comments?|Note)\s*:\s*([\s\S]{1,800})`, "i"),
  ]);
  const listingUrl = extractUrl(text, portal);

  return {
    portal,
    name,
    phone,
    email,
    propertyAddress,
    listingUrl,
    price,
    message,
    intent: inferIntent(portal, text),
    sourceDetail: PORTAL_VERSION[portal],
    warnings: [],
  };
}

function inferIntent(portal: EmailPortal, text: string): string | undefined {
  const s = text.toLowerCase();
  if (/\bsell|seller|home valuation|what is my home worth\b/.test(s)) return "selling";
  if (portal !== "generic" || /\bbuy|buyer|tour|showing|listing|property\b/.test(s)) return "buying";
  return undefined;
}

function shouldUseAiFallback(parsed: ParsedEmailLead): boolean {
  return !parsed.name || (!parsed.phone && !parsed.email);
}

export async function parseEmailLead(
  input: EmailLeadParseInput,
  opts?: { useAiFallback?: boolean },
): Promise<ParsedEmailLead> {
  const parsed = parseDeterministic(input);
  if (opts?.useAiFallback === false || !shouldUseAiFallback(parsed)) return parsed;

  const ai = await parseWithAi(input, parsed.portal).catch((err) => {
    console.warn("[email-intake] AI parse fallback failed:", err instanceof Error ? err.message : err);
    return null;
  });
  if (!ai) return parsed;

  return {
    ...parsed,
    ...Object.fromEntries(
      Object.entries(ai).filter(([, value]) => typeof value === "string" && value.trim().length > 0),
    ),
    portal: parsed.portal,
    sourceDetail: parsed.sourceDetail,
    warnings: [...parsed.warnings, "email_parsed_by_ai"],
  };
}

async function parseWithAi(
  input: EmailLeadParseInput,
  portal: EmailPortal,
): Promise<Partial<ParsedEmailLead> | null> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;

  const client = new OpenAI({ apiKey });
  const body = bodyText(input).slice(0, 6000);
  const completion = await client.chat.completions.create({
    model: process.env.LLM_MODEL || "gpt-4o-mini",
    temperature: 0,
    messages: [
      {
        role: "system",
        content:
          "Extract real estate lead fields from an inbound portal alert email. Return only facts present in the email. Do not infer SMS consent.",
      },
      {
        role: "user",
        content: JSON.stringify({
          from: input.from ?? "",
          subject: input.subject ?? "",
          portal,
          body,
        }),
      },
    ],
    response_format: {
      type: "json_schema",
      json_schema: {
        name: "email_lead_parse",
        strict: true,
        schema: {
          type: "object",
          additionalProperties: false,
          properties: {
            name: { type: ["string", "null"] },
            phone: { type: ["string", "null"] },
            email: { type: ["string", "null"] },
            propertyAddress: { type: ["string", "null"] },
            listingUrl: { type: ["string", "null"] },
            price: { type: ["string", "null"] },
            message: { type: ["string", "null"] },
            intent: { type: ["string", "null"] },
          },
          required: ["name", "phone", "email", "propertyAddress", "listingUrl", "price", "message", "intent"],
        },
      },
    },
  });
  const content = completion.choices[0]?.message?.content;
  if (!content) return null;
  const raw = JSON.parse(content) as Record<string, unknown>;
  const out: Partial<ParsedEmailLead> = {};
  for (const key of ["name", "phone", "email", "propertyAddress", "listingUrl", "price", "message", "intent"] as const) {
    if (typeof raw[key] === "string" && raw[key].trim()) {
      if (key === "phone") {
        const validation = validatePhoneNumber(raw[key]);
        if (validation.valid) out.phone = validation.normalized;
      } else {
        out[key] = raw[key].trim();
      }
    }
  }
  return out;
}
