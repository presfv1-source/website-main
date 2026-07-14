import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireSuperAdmin } from "@/lib/guards";
import { realtimeEnabled, realtimeModel } from "@/lib/voice/realtime-session";

/**
 * Voice runtime status — which stack answers calls, and how ready the
 * standby one is. Read-only: the actual switch is env-var driven
 * (OPENAI_REALTIME_ENABLED) so it can only change with a Replit
 * secrets update + republish, never by accident from the UI.
 */
export async function GET() {
  const session = await getSession();
  const deny = requireSuperAdmin(session);
  if (deny) return deny;

  const realtimeChecks = {
    openaiApiKey: !!process.env.OPENAI_API_KEY,
    model: !!(process.env.OPENAI_REALTIME_MODEL?.trim()),
    webhookSecret: !!(process.env.OPENAI_REALTIME_WEBHOOK_SECRET?.trim()),
    enabledFlag: realtimeEnabled(),
  };

  return NextResponse.json({
    success: true,
    data: {
      active: realtimeEnabled() ? "openai_realtime" : "retell",
      retell: {
        configured: !!(
          process.env.RETELL_API_KEY &&
          (process.env.RETELL_CUSTOM_LLM_AGENT_ID || process.env.RETELL_AGENT_ID)
        ),
      },
      realtime: {
        model: realtimeModel(),
        checks: realtimeChecks,
        ready:
          realtimeChecks.openaiApiKey &&
          realtimeChecks.model &&
          realtimeChecks.webhookSecret,
      },
    },
  });
}
