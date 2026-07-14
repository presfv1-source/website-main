import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { sendSms } from "@/lib/twilio";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session || session.platformRole !== "super_admin") {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  let payload: { to?: string; from?: string; body?: string; messagingServiceSid?: string } = {};
  try {
    payload = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const to = (payload.to ?? "").trim();
  const body = (payload.body ?? "LeadHandler diagnostic SMS").trim();
  if (!/^\+\d{8,15}$/.test(to)) {
    return NextResponse.json({ error: "Invalid 'to' (must be E.164 like +18327803970)" }, { status: 400 });
  }
  if (!body) {
    return NextResponse.json({ error: "Empty body" }, { status: 400 });
  }

  try {
    const result = await sendSms({
      to,
      body,
      from: payload.from?.trim() || undefined,
      messagingServiceSid: payload.messagingServiceSid?.trim() || undefined,
    });
    return NextResponse.json({ ok: result.queued, sid: result.sid ?? null });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[twilio-debug:test-send] failed:", message);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
