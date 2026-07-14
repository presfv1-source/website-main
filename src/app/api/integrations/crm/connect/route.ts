import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { crmConnections } from "@/lib/db/schema";
import { eq, and } from "drizzle-orm";
import { encrypt } from "@/lib/encryption";
import { getCrmProvider } from "@/lib/integrations/crm-provider";
import { registerFubWebhooks, removeRegisteredFubWebhooks } from "@/lib/integrations/fub-webhooks";
import { fubFetch } from "@/lib/integrations/providers/followupboss";
import { extractFubAccountId } from "@/lib/integrations/fub-identity";
import {
  assertFubAccountAvailable,
  isFubAccountAffinityError,
} from "@/lib/integrations/fub-account-affinity";
import "@/lib/integrations/crm-sync";

async function requireAuth() {
  const session = await getSession();
  if (!session?.brokerageId || (session.role !== "owner" && session.role !== "broker")) {
    return null;
  }
  return session;
}

const SUPPORTED_PROVIDERS = ["followupboss", "liondesk"];

export async function POST(request: NextRequest) {
  const session = await requireAuth();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  let body: { provider?: string; apiKey?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const { provider: providerName, apiKey } = body;
  if (!providerName || !SUPPORTED_PROVIDERS.includes(providerName)) {
    return NextResponse.json({ error: "Unsupported CRM provider" }, { status: 400 });
  }
  if (!apiKey || typeof apiKey !== "string" || apiKey.trim().length === 0) {
    return NextResponse.json({ error: "API key is required" }, { status: 400 });
  }

  const provider = getCrmProvider(providerName);
  if (!provider) {
    return NextResponse.json({ error: "Provider not found" }, { status: 400 });
  }

  try {
    const validation = await provider.validateCredentials(apiKey.trim());
    if (!validation.success) {
      return NextResponse.json(
        { error: validation.error ?? "Invalid API key. Please check your credentials." },
        { status: 400 }
      );
    }

    const agentCount = validation.data?.agentCount ?? 0;
    let fubAccountId: string | null = null;
    if (providerName === "followupboss") {
      try {
        const identityResponse = await fubFetch(apiKey.trim(), "/identity");
        if (!identityResponse.ok) throw new Error(`identity_http_${identityResponse.status}`);
        fubAccountId = extractFubAccountId(await identityResponse.json());
      } catch (identityError) {
        console.warn("[crm/connect] FUB identity lookup failed; existing connection was left unchanged:", identityError);
      }
      if (!fubAccountId) {
        return NextResponse.json(
          { error: "Follow Up Boss could not confirm the account identity. Nothing was changed; try again shortly." },
          { status: 502 },
        );
      }
      await assertFubAccountAvailable(session.brokerageId!, fubAccountId);
    }
    const encKey = encrypt(apiKey.trim());

    const existingConnections = await db
      .select()
      .from(crmConnections)
      .where(eq(crmConnections.brokerageId, session.brokerageId!));

    const sameProvider = existingConnections.find((c) => c.provider === providerName);
    const otherActive = existingConnections.find((c) => c.provider !== providerName && c.status === "connected");

    const sameProviderConfig = (sameProvider?.config ?? {}) as Record<string, unknown>;
    const fubAccountChanged = providerName === "followupboss" && !!(
      sameProvider
      && fubAccountId
      && (sameProvider.externalAccountId || sameProviderConfig.fubAccountId)
      && String(sameProvider.externalAccountId || sameProviderConfig.fubAccountId) !== fubAccountId
    );
    if (sameProvider && fubAccountChanged) {
      await removeRegisteredFubWebhooks(sameProvider).catch((cleanupError) => {
        console.warn("[crm/connect] Old-account FUB webhook cleanup failed:", cleanupError);
        return null;
      });
      delete sameProviderConfig.fubWebhookIds;
      delete sameProviderConfig.webhookReady;
      delete sameProviderConfig.lastWebhookRegistrationError;
      delete sameProviderConfig.fubAccountId;
    }

    if (otherActive) {
      await db
        .update(crmConnections)
        .set({
          status: "disconnected",
          accessTokenEnc: null,
          config: {},
          updatedAt: new Date(),
        })
        .where(eq(crmConnections.id, otherActive.id));
    }

    // Webhook registration for FUB needs the connection row to exist first
    // (registerFubWebhooks reads the encrypted token from crm_connections).
    // Track whether to register webhooks; we do it after the insert/update below.
    let registerFubAfter = false;
    if (providerName === "followupboss") {
      const appUrl = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ?? null;
      if (appUrl) {
        registerFubAfter = true;
      } else {
        console.warn("[crm/connect] NEXT_PUBLIC_APP_URL not set; skipping FUB webhook registration");
      }
    }
    const newWebhookId: string | null = null;

    if (sameProvider) {
      // Preserve previous webhookId if re-registration didn't produce a new one.
      const webhookId = newWebhookId ?? sameProvider.webhookId ?? null;
      await db
        .update(crmConnections)
        .set({
          status: "connected",
          accessTokenEnc: encKey,
          refreshTokenEnc: null,
          tokenExpiresAt: null,
          externalAccountId: fubAccountId,
          webhookId,
          lastError: null,
          lastSyncAt: new Date(),
          config: {
            ...sameProviderConfig,
            enabled: true,
            agentCount,
            lastCredentialCheckAt: new Date().toISOString(),
            ...(providerName === "followupboss"
              ? { fubAuthKind: "api_key", lastCredentialCheckStatus: "verified", fubAccountId }
              : {}),
            ...(providerName === "followupboss" && !(sameProvider.config as Record<string, unknown> | null)?.fubReconciliationCursor
              ? { fubReconciliationCursor: new Date().toISOString() }
              : {}),
          },
          updatedAt: new Date(),
        })
        .where(eq(crmConnections.id, sameProvider.id));
    } else {
      await db.insert(crmConnections).values({
        brokerageId: session.brokerageId!,
        provider: providerName,
        status: "connected",
        accessTokenEnc: encKey,
        externalAccountId: fubAccountId,
        webhookId: newWebhookId,
        lastSyncAt: new Date(),
        config: {
          enabled: true,
          agentCount,
          lastCredentialCheckAt: new Date().toISOString(),
          ...(providerName === "followupboss"
            ? { fubAuthKind: "api_key", lastCredentialCheckStatus: "verified", fubAccountId }
            : {}),
          ...(providerName === "followupboss" ? { fubReconciliationCursor: new Date().toISOString() } : {}),
        },
      });
    }

    let fubWebhookResult: { registered: Array<{ event: string; webhookId: string | null; error?: string }> } | null = null;
    if (registerFubAfter) {
      try {
        const appUrl = process.env.NEXT_PUBLIC_APP_URL!.replace(/\/$/, "");
        const wh = await registerFubWebhooks(session.brokerageId!, appUrl);
        fubWebhookResult = { registered: wh.registered };
        for (const r of wh.registered) {
          if (r.error) console.warn(`[crm/connect] FUB webhook (${r.event}) failed (non-blocking):`, r.error);
        }
      } catch (whErr) {
        console.warn("[crm/connect] FUB webhook registration threw (non-blocking):", whErr);
      }
    }

    let importResult = null;
    try {
      const { importAgentsFromCrm, syncTagsFromCrm } = await import("@/lib/integrations/crm-sync");
      const agentImport = await importAgentsFromCrm(session.brokerageId!, providerName);
      const tagSync = await syncTagsFromCrm(session.brokerageId!, providerName);
      importResult = {
        agentsImported: agentImport.imported,
        agentsSkipped: agentImport.skipped,
        agents: agentImport.agents,
        tagsSynced: tagSync.synced,
        tags: tagSync.tags,
      };
    } catch (importErr) {
      console.warn(`[crm/connect] Auto-import for ${providerName} failed (non-blocking):`, importErr);
    }

    const leadImportNote =
      providerName === "followupboss"
        ? "Existing FUB people are not imported automatically. Use Sync FUB Now to backfill recent people, or wait for new leads to arrive from FUB."
        : undefined;

    return NextResponse.json({ success: true, agentCount, importResult, leadImportNote, fubWebhookResult });
  } catch (e) {
    if (isFubAccountAffinityError(e)) {
      return NextResponse.json(
        { error: "This Follow Up Boss account is already connected to another brokerage." },
        { status: 409 },
      );
    }
    console.error(`[crm/connect] Error connecting ${providerName}:`, e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export async function GET() {
  const session = await requireAuth();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  try {
    const connections = await db
      .select()
      .from(crmConnections)
      .where(eq(crmConnections.brokerageId, session.brokerageId!));

    const activeConnection = connections.find((c) => c.status === "connected");

    if (!activeConnection) {
      return NextResponse.json({ connected: false, provider: null });
    }

    const config = (activeConnection.config as Record<string, unknown>) || {};

    return NextResponse.json({
      connected: true,
      provider: activeConnection.provider,
      enabled: config.enabled !== false,
      agentCount: typeof config.agentCount === "number" ? config.agentCount : undefined,
      lastSyncAt: activeConnection.lastSyncAt?.toISOString() ?? null,
      lastError: activeConnection.lastError ?? null,
    });
  } catch (e) {
    console.error("[crm/connect] GET error:", e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const session = await requireAuth();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  const provider = request.nextUrl.searchParams.get("provider");

  try {
    const connections = await db
      .select()
      .from(crmConnections)
      .where(
        provider
          ? and(eq(crmConnections.brokerageId, session.brokerageId!), eq(crmConnections.provider, provider))
          : eq(crmConnections.brokerageId, session.brokerageId!)
      );

    for (const conn of connections) {
      if (conn.status === "connected") {
        if (conn.provider === "followupboss") {
          const cleanup = await removeRegisteredFubWebhooks(conn).catch(() => null);
          if (cleanup?.failed.length) {
            console.warn(`[crm/connect] ${cleanup.failed.length} FUB webhook(s) could not be removed during disconnect`);
          }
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
          .where(eq(crmConnections.id, conn.id));
      }
    }

    return NextResponse.json({ success: true });
  } catch (e) {
    console.error("[crm/connect] DELETE error:", e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  const session = await requireAuth();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  let body: { provider?: string; enabled?: boolean };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  if (typeof body.enabled !== "boolean") {
    return NextResponse.json({ error: "enabled (boolean) is required" }, { status: 400 });
  }

  try {
    const connections = await db
      .select()
      .from(crmConnections)
      .where(eq(crmConnections.brokerageId, session.brokerageId!));

    const target = body.provider
      ? connections.find((c) => c.provider === body.provider && c.status === "connected")
      : connections.find((c) => c.status === "connected");

    if (!target) {
      return NextResponse.json({ error: "No active connection found" }, { status: 404 });
    }

    const config = { ...(target.config as Record<string, unknown> || {}), enabled: body.enabled };

    await db
      .update(crmConnections)
      .set({ config, updatedAt: new Date() })
      .where(eq(crmConnections.id, target.id));

    return NextResponse.json({ success: true, enabled: body.enabled });
  } catch (e) {
    console.error("[crm/connect] PATCH error:", e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
