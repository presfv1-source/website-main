import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { resolveBrokerage, updateBrokerage } from "@/lib/db/queries";
import { requireRole } from "@/lib/guards";
import { hasAtLeastRole, isOwner as isOwnerRole } from "@/lib/roles";

export async function GET() {
  try {
    const session = await getSession();
    const deny = requireRole(session, "broker");
    if (deny) return deny;

    const brokerage = await resolveBrokerage(session!.userId);
    return NextResponse.json({ success: true, data: brokerage });
  } catch (err) {
    console.error("[brokerage GET]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const session = await getSession();
    const deny = requireRole(session, "broker");
    if (deny) return deny;

    const effectiveRole = session!.effectiveRole ?? session!.role;
    const isOwner = hasAtLeastRole(effectiveRole, "broker");
    const isBrokerProOrAbove = hasAtLeastRole(effectiveRole, "broker");

    const body = await request.json().catch(() => null);
    if (!body) {
      return NextResponse.json({ success: false, error: "Invalid JSON" }, { status: 400 });
    }

    const brokerage = await resolveBrokerage(session!.userId);

    const updates: Record<string, string | boolean | number | string[] | null> = {};
    if (typeof body.name === "string" && body.name.trim()) updates.name = body.name.trim();
    if (isOwner && typeof body.twilioFromNumber === "string") {
      try {
        const { assignExternalNumber, releaseNumber } = await import("@/lib/twilio-numbers");
        const numValue = body.twilioFromNumber.trim();
        if (numValue) {
          await assignExternalNumber(brokerage.id, numValue);
        } else {
          const released = await releaseNumber(brokerage.id);
          if (!released) {
            return NextResponse.json({ success: false, error: "No number to release or release failed" }, { status: 400 });
          }
        }
      } catch (numErr) {
        const numMessage = numErr instanceof Error ? numErr.message : "Number operation failed";
        return NextResponse.json({ success: false, error: numMessage }, { status: 400 });
      }
    }
    if (isOwner && (body.twilioMessagingServiceSid === null || typeof body.twilioMessagingServiceSid === "string")) {
      const raw = (body.twilioMessagingServiceSid ?? "").toString().trim();
      if (raw === "") {
        updates.twilioMessagingServiceSid = "";
      } else if (/^MG[a-fA-F0-9]{32}$/.test(raw)) {
        updates.twilioMessagingServiceSid = raw;
      } else {
        return NextResponse.json(
          { success: false, error: "Invalid Twilio Messaging Service SID (must start with MG and be 34 characters)" },
          { status: 400 }
        );
      }
    }
    if (typeof body.timezone === "string") updates.timezone = body.timezone.trim();
    if (typeof body.routingMode === "string") updates.routingMode = body.routingMode.trim();
    if (typeof body.notifyEmailNewLead === "boolean") updates.notifyEmailNewLead = body.notifyEmailNewLead;
    if (typeof body.notifySmsHotLead === "boolean") updates.notifySmsHotLead = body.notifySmsHotLead;
    if (typeof body.notifyDailyDigest === "boolean") updates.notifyDailyDigest = body.notifyDailyDigest;
    if (typeof body.notifyWeeklyReport === "boolean") updates.notifyWeeklyReport = body.notifyWeeklyReport;
    if (Array.isArray(body.weeklyReportRecipients)) {
      const cleaned = (body.weeklyReportRecipients as unknown[])
        .map((s) => (typeof s === "string" ? s.trim() : ""))
        .filter((s) => s.length > 0 && s.includes("@"));
      updates.weeklyReportRecipients = Array.from(new Set(cleaned));
    } else if (body.weeklyReportRecipients === null) {
      updates.weeklyReportRecipients = null;
    }
    if (typeof body.notifyEscalationAlerts === "boolean") updates.notifyEscalationAlerts = body.notifyEscalationAlerts;
    if (isBrokerProOrAbove && (body.aiSystemPrompt === null || typeof body.aiSystemPrompt === "string")) updates.aiSystemPrompt = body.aiSystemPrompt ?? "";
    if (isOwner && typeof body.aiProvider === "string") updates.aiProvider = body.aiProvider.trim();
    if (isOwner && typeof body.aiModel === "string") updates.aiModel = body.aiModel.trim();
    if (isBrokerProOrAbove && typeof body.conversationStyle === "string" && ["direct", "conversational", "concierge"].includes(body.conversationStyle)) updates.conversationStyle = body.conversationStyle;
    if (isOwner && typeof body.qualificationPrompt === "string") updates.qualificationPrompt = body.qualificationPrompt;
    if (isOwner && typeof body.firstMessageTemplate === "string") updates.firstMessageTemplate = body.firstMessageTemplate;
    if (isOwner && typeof body.followUpTemplate === "string") updates.followUpTemplate = body.followUpTemplate;
    if (isBrokerProOrAbove && typeof body.reEngagementEnabled === "boolean") updates.reEngagementEnabled = body.reEngagementEnabled;
    if (isBrokerProOrAbove && typeof body.reEngagementDays === "number") updates.reEngagementDays = body.reEngagementDays;
    if (isOwner && typeof body.assumeConsentForCrmImports === "boolean") updates.assumeConsentForCrmImports = body.assumeConsentForCrmImports;
    if (isOwner && typeof body.importConsentOverride === "boolean") updates.importConsentOverride = body.importConsentOverride;
    if (isOwner && typeof body.crmAutoWriteback === "boolean") updates.crmAutoWriteback = body.crmAutoWriteback;
    if (isOwner && (body.importConsentSource === null || typeof body.importConsentSource === "string")) {
      const v = (body.importConsentSource ?? "").toString().trim();
      const ALLOWED = ["", "crm_legacy", "broker_attestation", "captured_at_signup", "double_opt_in", "other"];
      if (ALLOWED.includes(v)) {
        updates.importConsentSource = v === "" ? null : v;
      } else {
        return NextResponse.json(
          { success: false, error: "Invalid importConsentSource" },
          { status: 400 },
        );
      }
    }

    // Server-side compliance attestation: enabling importConsentOverride
    // (which lets the AI auto-text CRM-imported leads with unknown consent)
    // requires a documented consent source. Reject the PATCH if the override
    // is being flipped on without a non-empty source — either in this same
    // payload or already saved on the brokerage.
    const turningOverrideOn = updates.importConsentOverride === true;
    if (turningOverrideOn) {
      const incomingSource = updates.importConsentSource;
      const effectiveSource =
        incomingSource === undefined ? brokerage.importConsentSource : incomingSource;
      if (!effectiveSource || (typeof effectiveSource === "string" && effectiveSource.trim() === "")) {
        return NextResponse.json(
          {
            success: false,
            error: {
              code: "IMPORT_CONSENT_SOURCE_REQUIRED",
              message:
                "Pick an Imported Lead Consent Source before enabling AI auto-engagement on imported leads.",
            },
          },
          { status: 400 },
        );
      }
    }
    if (typeof body.messagingHoursStart === "number" && body.messagingHoursStart >= 5 && body.messagingHoursStart <= 12) updates.messagingHoursStart = body.messagingHoursStart;
    if (typeof body.messagingHoursEnd === "number" && body.messagingHoursEnd >= 12 && body.messagingHoursEnd <= 22) updates.messagingHoursEnd = body.messagingHoursEnd;
    if (typeof body.marketArea === "string") updates.marketArea = body.marketArea.trim();
    if (typeof body.cta === "string") updates.cta = body.cta.trim();
    if (typeof body.businessHours === "string") updates.businessHours = body.businessHours.trim();
    if (typeof body.specialties === "string") updates.specialties = body.specialties.trim();

    if (Object.keys(updates).length === 0) {
      const freshBrokerage = await resolveBrokerage(session!.userId);
      return NextResponse.json({ success: true, data: freshBrokerage });
    }

    const updated = await updateBrokerage(brokerage.id, updates);
    return NextResponse.json({ success: true, data: updated });
  } catch (err) {
    console.error("[brokerage PATCH]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}
