import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { crmConnections } from "@/lib/db/schema";
import { eq, and } from "drizzle-orm";
import { encrypt, decrypt } from "@/lib/encryption";
import { registerFubWebhooks } from "@/lib/integrations/fub-webhooks";

function getAppUrl(): string | null {
  const url = process.env.NEXT_PUBLIC_APP_URL;
  return url ? url.replace(/\/$/, "") : null;
}

async function requireAuth() {
  const session = await getSession();
  if (!session?.brokerageId || (session.role !== "owner" && session.role !== "broker")) {
    return null;
  }
  return session;
}

export async function POST(request: Request) {
  const session = await requireAuth();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  let body: { apiKey?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const { apiKey } = body;
  if (!apiKey || typeof apiKey !== "string" || apiKey.trim().length === 0) {
    return NextResponse.json({ error: "API key is required" }, { status: 400 });
  }

  try {
    const testRes = await fetch("https://api.followupboss.com/v1/users", {
      method: "GET",
      headers: {
        "Authorization": "Basic " + Buffer.from(apiKey.trim() + ":").toString("base64"),
        "Content-Type": "application/json",
      },
    });

    if (!testRes.ok) {
      const errText = await testRes.text().catch(() => "");
      console.error("[fub/apikey] Test connection failed:", testRes.status, errText);
      return NextResponse.json(
        { error: "Invalid API key. Check your Follow Up Boss admin panel under Admin → API." },
        { status: 400 }
      );
    }

    const data = await testRes.json();
    const agentCount = Array.isArray(data.users) ? data.users.length : (Array.isArray(data) ? data.length : 0);

    // Capture the FUB account id so the embedded-app iframe can match
    // signed-context loads back to this brokerage.
    let fubAccountId: string | null = null;
    try {
      const idRes = await fetch("https://api.followupboss.com/v1/identity", {
        method: "GET",
        headers: {
          "Authorization": "Basic " + Buffer.from(apiKey.trim() + ":").toString("base64"),
          "Content-Type": "application/json",
        },
      });
      if (idRes.ok) {
        const idData = await idRes.json();
        const raw =
          idData?.account?.id ??
          idData?.accountId ??
          idData?.account ??
          idData?.account?.anchorId;
        if (raw != null) fubAccountId = String(raw);
      }
    } catch (e) {
      console.warn("[fub/apikey] Identity lookup failed (non-blocking):", e);
    }

    const encKey = encrypt(apiKey.trim());

    const allConnections = await db
      .select()
      .from(crmConnections)
      .where(eq(crmConnections.brokerageId, session.brokerageId!));

    for (const conn of allConnections) {
      if (conn.provider !== "followupboss" && conn.status === "connected") {
        await db
          .update(crmConnections)
          .set({ status: "disconnected", accessTokenEnc: null, config: {}, updatedAt: new Date() })
          .where(eq(crmConnections.id, conn.id));
      }
    }

    const existing = allConnections.find((c) => c.provider === "followupboss") ?? null;

    const appUrl = getAppUrl();
    const warnings: string[] = [];
    const newWebhookId: string | null = null;
    if (!appUrl) {
      console.warn("[fub/apikey] NEXT_PUBLIC_APP_URL not set; skipping webhook registration");
      warnings.push("NEXT_PUBLIC_APP_URL is missing, so Follow Up Boss webhooks could not be auto-registered.");
    }

    if (existing) {
      // Preserve previous webhookId if registration didn't produce a new one.
      const webhookId = newWebhookId ?? existing.webhookId ?? null;
      await db
        .update(crmConnections)
        .set({
          status: "connected",
          accessTokenEnc: encKey,
          refreshTokenEnc: null,
          tokenExpiresAt: null,
          webhookId,
          lastError: null,
          lastSyncAt: new Date(),
          config: {
            ...(existing.config as Record<string, unknown> || {}),
            enabled: true,
            agentCount,
            ...(fubAccountId ? { fubAccountId } : {}),
          },
          updatedAt: new Date(),
        })
        .where(eq(crmConnections.id, existing.id));
    } else {
      await db.insert(crmConnections).values({
        brokerageId: session.brokerageId!,
        provider: "followupboss",
        status: "connected",
        accessTokenEnc: encKey,
        webhookId: newWebhookId,
        lastSyncAt: new Date(),
        config: { enabled: true, agentCount, ...(fubAccountId ? { fubAccountId } : {}) },
      });
    }

    let fubWebhookResult: { registered: Array<{ event: string; webhookId: string | null; error?: string }> } | null = null;
    if (appUrl) {
      try {
        const wh = await registerFubWebhooks(session.brokerageId!, appUrl);
        fubWebhookResult = { registered: wh.registered };
        for (const r of wh.registered) {
          if (r.error) console.warn(`[fub/apikey] webhook (${r.event}) failed (non-blocking):`, r.error);
        }
      } catch (whErr) {
        console.warn("[fub/apikey] webhook registration threw (non-blocking):", whErr);
      }
    }

    let importResult = null;
    try {
      const { importAgentsFromCrm, syncTagsFromCrm } = await import("@/lib/integrations/crm-sync");
      const agentImport = await importAgentsFromCrm(session.brokerageId!, "followupboss");
      const tagSync = await syncTagsFromCrm(session.brokerageId!, "followupboss");
      importResult = {
        agentsImported: agentImport.imported,
        agentsSkipped: agentImport.skipped,
        agents: agentImport.agents,
        tagsSynced: tagSync.synced,
        tags: tagSync.tags,
      };
    } catch (importErr) {
      console.warn("[fub/apikey] Auto-import agents/tags failed (non-blocking):", importErr);
    }

    return NextResponse.json({
      success: true,
      agentCount,
      importResult,
      fubWebhookResult,
      warnings,
      leadImportNote:
        "Existing FUB people are not imported automatically. Use Sync FUB Now to backfill recent people, or wait for new leads to arrive from FUB.",
    });
  } catch (e) {
    console.error("[fub/apikey] Error:", e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export async function GET(request: Request) {
  const session = await requireAuth();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  try {
    const [connection] = await db
      .select()
      .from(crmConnections)
      .where(and(eq(crmConnections.brokerageId, session.brokerageId!), eq(crmConnections.provider, "followupboss")))
      .limit(1);

    if (!connection || connection.status !== "connected") {
      return NextResponse.json({ connected: false, enabled: false });
    }

    const config = (connection.config as Record<string, unknown>) || {};

    const url = new URL(request.url);
    if (url.searchParams.get("retest") === "true" && connection.accessTokenEnc) {
      try {
        const apiKey = decrypt(connection.accessTokenEnc);
        const testRes = await fetch("https://api.followupboss.com/v1/users", {
          method: "GET",
          headers: {
            "Authorization": "Basic " + Buffer.from(apiKey + ":").toString("base64"),
            "Content-Type": "application/json",
          },
        });

        if (!testRes.ok) {
          await db.update(crmConnections).set({
            lastError: `Re-test failed: ${testRes.status}`,
            updatedAt: new Date(),
          }).where(eq(crmConnections.id, connection.id));
          return NextResponse.json({ connected: false, error: "API key is no longer valid. Update it in settings." });
        }

        const data = await testRes.json();
        const agentCount = Array.isArray(data.users) ? data.users.length : (Array.isArray(data) ? data.length : 0);

        await db.update(crmConnections).set({
          lastSyncAt: new Date(),
          lastError: null,
          config: { ...config, agentCount },
          updatedAt: new Date(),
        }).where(eq(crmConnections.id, connection.id));

        if (!connection.webhookId) {
          const appUrl = getAppUrl();
          if (appUrl) {
            const wh = await registerFubWebhooks(connection.brokerageId, appUrl);
            for (const registration of wh.registered) {
              if (registration.error) {
                console.warn(`[fub/apikey] Retest webhook (${registration.event}) failed (non-blocking):`, registration.error);
              }
            }
          }
        }

        return NextResponse.json({
          connected: true,
          enabled: config.enabled !== false,
          agentCount,
          lastSyncAt: new Date().toISOString(),
          lastError: null,
        });
      } catch {
        return NextResponse.json({ connected: false, error: "Failed to validate connection" });
      }
    }

    return NextResponse.json({
      connected: true,
      enabled: config.enabled !== false,
      agentCount: typeof config.agentCount === "number" ? config.agentCount : undefined,
      lastSyncAt: connection.lastSyncAt?.toISOString() ?? null,
      lastError: connection.lastError ?? null,
    });
  } catch (e) {
    console.error("[fub/apikey] GET error:", e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export async function DELETE() {
  const session = await requireAuth();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  try {
    const [connection] = await db
      .select()
      .from(crmConnections)
      .where(and(eq(crmConnections.brokerageId, session.brokerageId!), eq(crmConnections.provider, "followupboss")))
      .limit(1);

    if (!connection) {
      return NextResponse.json({ error: "No connection found" }, { status: 404 });
    }

    await db
      .update(crmConnections)
      .set({
        status: "disconnected",
        accessTokenEnc: null,
        refreshTokenEnc: null,
        tokenExpiresAt: null,
        webhookId: null,
        lastError: null,
        config: {},
        updatedAt: new Date(),
      })
      .where(eq(crmConnections.id, connection.id));

    return NextResponse.json({ success: true });
  } catch (e) {
    console.error("[fub/apikey] DELETE error:", e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const session = await requireAuth();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  let body: { enabled?: boolean };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  if (typeof body.enabled !== "boolean") {
    return NextResponse.json({ error: "enabled (boolean) is required" }, { status: 400 });
  }

  try {
    const [connection] = await db
      .select()
      .from(crmConnections)
      .where(and(eq(crmConnections.brokerageId, session.brokerageId!), eq(crmConnections.provider, "followupboss")))
      .limit(1);

    if (!connection) {
      return NextResponse.json({ error: "No connection found" }, { status: 404 });
    }

    const config = { ...(connection.config as Record<string, unknown> || {}), enabled: body.enabled };

    await db
      .update(crmConnections)
      .set({
        config,
        updatedAt: new Date(),
      })
      .where(eq(crmConnections.id, connection.id));

    return NextResponse.json({ success: true, enabled: body.enabled });
  } catch (e) {
    console.error("[fub/apikey] PATCH error:", e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
