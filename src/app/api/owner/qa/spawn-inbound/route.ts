import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireSuperAdmin } from "@/lib/guards";
import { db } from "@/lib/db";
import { brokerages } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { processInboundSms, type InboundSmsPayload } from "@/lib/pipeline";

interface Body {
  brokerageId: string;
  fromPhone: string;
  body: string;
}

function randomSid() {
  const hex = "abcdef0123456789";
  let s = "SMtest";
  for (let i = 0; i < 26; i++) s += hex[Math.floor(Math.random() * hex.length)];
  return s;
}

function normalizePhone(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("+")) return trimmed;
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return digits ? `+${digits}` : null;
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  const deny = requireSuperAdmin(session);
  if (deny) return deny;

  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return NextResponse.json({ success: false, error: "Invalid JSON" }, { status: 400 });
  }

  const { brokerageId } = body;
  const fromPhone = normalizePhone(body.fromPhone || "");
  const text = (body.body || "").trim();

  if (!brokerageId || !fromPhone || !text) {
    return NextResponse.json(
      { success: false, error: "brokerageId, fromPhone and body are required" },
      { status: 400 },
    );
  }

  const [brokerage] = await db
    .select({ id: brokerages.id, twilioFromNumber: brokerages.twilioFromNumber })
    .from(brokerages)
    .where(eq(brokerages.id, brokerageId))
    .limit(1);

  if (!brokerage) {
    return NextResponse.json({ success: false, error: "Brokerage not found" }, { status: 404 });
  }
  if (!brokerage.twilioFromNumber) {
    return NextResponse.json(
      { success: false, error: "Brokerage has no Twilio number configured" },
      { status: 400 },
    );
  }

  const payload: InboundSmsPayload = {
    From: fromPhone,
    To: brokerage.twilioFromNumber,
    Body: text,
    MessageSid: randomSid(),
  };

  try {
    const result = await processInboundSms(payload);
    return NextResponse.json({ success: true, data: { brokerageId, fromPhone, result } });
  } catch (err) {
    console.error("[qa:spawn-inbound] failed:", err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 },
    );
  }
}
