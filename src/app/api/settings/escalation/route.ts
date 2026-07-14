import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireBrokerOwner } from "@/lib/guards";
import { resolveBrokerage, updateBrokerage } from "@/lib/db/queries";
import { getEntitlements } from "@/lib/entitlements";

function normalizeEscalationPhone(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return "";

  const compact = trimmed.replace(/[^\d+]/g, "");
  if (/^\+[1-9]\d{7,14}$/.test(compact)) return compact;

  const digits = trimmed.replace(/\D/g, "");
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;

  return null;
}

export async function GET() {
  const session = await getSession();
  const deny = requireBrokerOwner(session);
  if (deny) return deny;

  const entitlements = getEntitlements(session!.effectiveRole ?? session!.role);
  if (!entitlements.canUseEscalationRules) {
    return NextResponse.json(
      { success: false, error: { code: "FORBIDDEN", message: "Escalation rules require a Pro plan" } },
      { status: 403 }
    );
  }

  try {
    const brokerage = await resolveBrokerage(session!.userId);
    return NextResponse.json({
      success: true,
      data: {
        escalationTarget: brokerage.escalationTarget ?? "",
        escalationMinutes:
          typeof brokerage.escalationMinutes === "number" && brokerage.escalationMinutes >= 5
            ? brokerage.escalationMinutes
            : 30,
        escalationNextAgentEnabled: brokerage.escalationNextAgentEnabled ?? false,
        escalationBusinessHoursOnly: brokerage.escalationBusinessHoursOnly ?? false,
      },
    });
  } catch (err) {
    console.error("[escalation GET]", err);
    return NextResponse.json(
      { success: false, error: { code: "SERVER_ERROR", message: "Failed to load escalation settings" } },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const session = await getSession();
  const deny = requireBrokerOwner(session);
  if (deny) return deny;

  const entitlements = getEntitlements(session!.effectiveRole ?? session!.role);
  if (!entitlements.canUseEscalationRules) {
    return NextResponse.json(
      { success: false, error: { code: "FORBIDDEN", message: "Escalation rules require a Pro plan" } },
      { status: 403 }
    );
  }

  let body: {
    escalationTarget?: string;
    escalationMinutes?: number;
    escalationNextAgentEnabled?: boolean;
    escalationBusinessHoursOnly?: boolean;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, error: { code: "BAD_REQUEST", message: "Invalid JSON" } },
      { status: 400 }
    );
  }

  const escalationTarget =
    typeof body.escalationTarget === "string" ? normalizeEscalationPhone(body.escalationTarget) : "";
  if (escalationTarget === null) {
    return NextResponse.json(
      { success: false, error: { code: "BAD_REQUEST", message: "Enter a valid mobile number for escalation alerts" } },
      { status: 400 }
    );
  }
  const rawMinutes = body.escalationMinutes;
  const escalationMinutes =
    typeof rawMinutes === "number" && !Number.isNaN(rawMinutes) && rawMinutes >= 5
      ? Math.min(1440, Math.round(rawMinutes))
      : 30;
  const escalationNextAgentEnabled = body.escalationNextAgentEnabled === true;
  const escalationBusinessHoursOnly = body.escalationBusinessHoursOnly === true;

  try {
    const brokerage = await resolveBrokerage(session!.userId);
    await updateBrokerage(brokerage.id, {
      escalationTarget: escalationTarget || null,
      escalationMinutes,
      escalationNextAgentEnabled,
      escalationBusinessHoursOnly,
    });
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("[escalation POST]", err);
    return NextResponse.json(
      { success: false, error: { code: "SERVER_ERROR", message: "Failed to save escalation settings" } },
      { status: 500 }
    );
  }
}
