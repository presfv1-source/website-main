import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { runFubDiagnostic } from "@/lib/integrations/crm-sync";

async function requireAuth() {
  const session = await getSession();
  if (!session?.brokerageId || (session.role !== "owner" && session.role !== "broker")) {
    return null;
  }
  return session;
}

export async function GET() {
  const session = await requireAuth();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  try {
    const result = await runFubDiagnostic(session.brokerageId!, 10);
    return NextResponse.json({ success: !result.error, data: result });
  } catch (e) {
    console.error("[fub/diagnostic] error:", e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
