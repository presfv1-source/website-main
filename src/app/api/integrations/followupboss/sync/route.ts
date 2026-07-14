import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { syncLeadsFromCrm } from "@/lib/integrations/crm-sync";

async function requireAuth() {
  const session = await getSession();
  if (!session?.brokerageId || (session.role !== "owner" && session.role !== "broker")) {
    return null;
  }
  return session;
}

export async function POST(request: NextRequest) {
  const session = await requireAuth();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  let body: { maxLeads?: number } = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const maxLeads = typeof body.maxLeads === "number" ? Math.min(Math.max(body.maxLeads, 1), 500) : 200;

  try {
    const result = await syncLeadsFromCrm(session.brokerageId!, "followupboss", { maxLeads });
    return NextResponse.json({ success: !result.error, data: result });
  } catch (e) {
    console.error("[fub/sync] error:", e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
