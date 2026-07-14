import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import {
  importAgentsFromCrm,
  detectLeadsFromCrm,
  importLeadsFromCrm,
  syncTagsFromCrm,
  syncAgentRoster,
  getCrmImportedAgents,
  getCrmTags,
  updateAgentMappingStatus,
  syncLeadsFromCrm,
  runFubDiagnostic,
} from "@/lib/integrations/crm-sync";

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

  let body: { action: string; provider?: string; leadIds?: string[]; limit?: number; offset?: number; maxLeads?: number; agentUpdates?: { externalId: string; isActive: boolean }[] };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const provider = body.provider ?? "followupboss";
  const brokerageId = session.brokerageId!;

  try {
    switch (body.action) {
      case "import-agents": {
        const result = await importAgentsFromCrm(brokerageId, provider);
        return NextResponse.json({ success: !result.error, data: result });
      }

      case "detect-leads": {
        const result = await detectLeadsFromCrm(brokerageId, provider, {
          limit: body.limit,
          offset: body.offset,
        });
        return NextResponse.json({ success: !result.error, data: result });
      }

      case "import-leads": {
        if (!body.leadIds || !Array.isArray(body.leadIds) || body.leadIds.length === 0) {
          return NextResponse.json({ error: "leadIds array is required" }, { status: 400 });
        }
        const result = await importLeadsFromCrm(brokerageId, provider, body.leadIds);
        return NextResponse.json({ success: !result.error, data: result });
      }

      case "sync-tags": {
        const result = await syncTagsFromCrm(brokerageId, provider);
        return NextResponse.json({ success: !result.error, data: result });
      }

      case "sync-roster": {
        const result = await syncAgentRoster(brokerageId, provider);
        return NextResponse.json({ success: !result.error, data: result });
      }

      case "get-imported-agents": {
        const agents = await getCrmImportedAgents(brokerageId, provider);
        return NextResponse.json({ success: true, data: agents });
      }

      case "get-tags": {
        const tags = await getCrmTags(brokerageId, provider);
        return NextResponse.json({ success: true, data: tags });
      }

      case "update-agent-status": {
        if (!body.agentUpdates || !Array.isArray(body.agentUpdates)) {
          return NextResponse.json({ error: "agentUpdates array is required" }, { status: 400 });
        }
        const result = await updateAgentMappingStatus(brokerageId, provider, body.agentUpdates);
        return NextResponse.json({ success: true, data: result });
      }

      case "sync-leads-now": {
        const maxLeads = typeof body.maxLeads === "number" ? body.maxLeads : 200;
        const result = await syncLeadsFromCrm(brokerageId, provider, { maxLeads });
        return NextResponse.json({ success: !result.error, data: result });
      }

      case "fub-diagnostic": {
        const result = await runFubDiagnostic(brokerageId, 10);
        return NextResponse.json({ success: !result.error, data: result });
      }

      default:
        return NextResponse.json({ error: `Unknown action: ${body.action}` }, { status: 400 });
    }
  } catch (err) {
    console.error("[crm-sync]", err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
