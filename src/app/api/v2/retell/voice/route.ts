import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireRole, requireSuperAdmin, isSuperAdmin } from "@/lib/guards";
import { getRetellClient } from "@/lib/retell";
import { env } from "@/lib/env.mjs";

export const dynamic = "force-dynamic";

function resolveAgentId(): string | null {
  const id = env.server.RETELL_CUSTOM_LLM_AGENT_ID || env.server.RETELL_AGENT_ID;
  return id && id.length > 0 ? id : null;
}

/**
 * Publish the agent so a newly-saved voice goes live for the next call.
 *
 * The Retell SDK's `agent.publish` returns an empty 2xx body but the client
 * still attempts `JSON.parse('')`, which raises `SyntaxError: Unexpected end
 * of JSON input`. Publish is a best-effort follow-up to `agent.update` — the
 * voice change has already persisted at this point, so we swallow the empty-
 * body parse error and log anything else without failing the request.
 */
async function safePublishAgent(agentId: string, version: number): Promise<void> {
  try {
    const client = getRetellClient();
    await client.agent.publish(agentId, { version });
  } catch (err) {
    const isEmptyBodyParseError =
      err instanceof SyntaxError && /JSON/i.test(err.message);
    if (isEmptyBodyParseError) {
      // Expected: publish returns empty 2xx body, SDK tries to JSON.parse it.
      return;
    }
    console.error("[retell/voice PATCH] publish failed (continuing):", err);
  }
}

export async function GET() {
  try {
    const session = await getSession();
    const deny = requireRole(session, "broker");
    if (deny) return deny;

    const agentId = resolveAgentId();
    if (!agentId) {
      return NextResponse.json(
        { success: false, error: "Retell agent is not configured" },
        { status: 500 }
      );
    }

    const client = getRetellClient();
    const [voices, agent] = await Promise.all([
      client.voice.list(),
      client.agent.retrieve(agentId),
    ]);

    // Restrict the voice picker to US-American-accented voices only.
    // `includes("american")` would let through "Latin American",
    // "Mexican American", "South American", etc., so we whitelist exact
    // US labels and explicitly reject any non-US "*american" variants.
    const americanOnly = voices.filter((v) => {
      const accent = (v.accent ?? "").trim().toLowerCase();
      if (!accent) return false;
      const nonUs = ["latin", "mexican", "south", "spanish", "canadian", "british", "australian", "indian", "irish", "scottish"];
      if (nonUs.some((bad) => accent.includes(bad))) return false;
      return accent === "american" || accent === "us" || accent === "en-us" || accent === "us english" || accent === "american english";
    });

    const sorted = [...americanOnly].sort((a, b) => {
      if (a.gender !== b.gender) return a.gender === "female" ? -1 : 1;
      return (a.voice_name ?? "").localeCompare(b.voice_name ?? "");
    });

    return NextResponse.json({
      success: true,
      data: {
        currentVoiceId: agent.voice_id ?? null,
        agentName: agent.agent_name ?? null,
        canEdit: isSuperAdmin(session),
        voices: sorted.map((v) => ({
          voice_id: v.voice_id,
          voice_name: v.voice_name,
          gender: v.gender,
          provider: v.provider,
          accent: v.accent ?? null,
          age: v.age ?? null,
          preview_audio_url: v.preview_audio_url ?? null,
        })),
      },
    });
  } catch (err) {
    console.error("[retell/voice GET]", err);
    return NextResponse.json(
      { success: false, error: "Failed to load voices" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const session = await getSession();
    const deny = requireSuperAdmin(session);
    if (deny) return deny;

    const body = await req.json().catch(() => null);
    const voiceId =
      body && typeof body === "object" && typeof body.voice_id === "string"
        ? body.voice_id.trim()
        : "";
    if (!voiceId) {
      return NextResponse.json(
        { success: false, error: "voice_id is required" },
        { status: 400 }
      );
    }

    const agentId = resolveAgentId();
    if (!agentId) {
      return NextResponse.json(
        { success: false, error: "Retell agent is not configured" },
        { status: 500 }
      );
    }

    const client = getRetellClient();

    const existing = await client.agent.retrieve(agentId);
    if (existing.voice_id === voiceId) {
      return NextResponse.json({
        success: true,
        data: {
          currentVoiceId: existing.voice_id ?? null,
          version: existing.version,
          unchanged: true,
        },
      });
    }

    const updated = await client.agent.update(agentId, { voice_id: voiceId });
    await safePublishAgent(agentId, updated.version);
    const refreshed = await client.agent.retrieve(agentId);

    console.log(
      `[retell/voice PATCH] user=${session!.email ?? session!.userId} agent=${agentId} voice=${voiceId} (was ${existing.voice_id})`
    );

    return NextResponse.json({
      success: true,
      data: {
        currentVoiceId: refreshed.voice_id ?? null,
        version: refreshed.version,
        unchanged: false,
      },
    });
  } catch (err) {
    console.error("[retell/voice PATCH]", err);
    return NextResponse.json(
      { success: false, error: "Failed to update voice" },
      { status: 500 }
    );
  }
}
