import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireSuperAdmin } from "@/lib/guards";
import { db } from "@/lib/db/index";
import { brokerages, ownerAuditLog } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { assignExternalNumber, releaseNumber, getNumberHealth } from "@/lib/twilio-numbers";

export async function GET() {
  const session = await getSession();
  const deny = requireSuperAdmin(session);
  if (deny) return deny;

  const rows = await db
    .select({
      id: brokerages.id,
      name: brokerages.name,
      twilioFromNumber: brokerages.twilioFromNumber,
      twilioNumberSid: brokerages.twilioNumberSid,
      numberProvisionedAt: brokerages.numberProvisionedAt,
    })
    .from(brokerages)
    .orderBy(brokerages.name);

  const healthPromises = rows.map(async (row) => {
    try {
      const health = await getNumberHealth(row.id);
      return {
        ...row,
        webhookStatus: health.webhookStatus,
        lastSmsActivity: health.lastSmsActivity,
        deliveryStats: health.deliveryStats,
        recentFailures: health.recentFailures,
      };
    } catch {
      return {
        ...row,
        webhookStatus: "unknown" as const,
        lastSmsActivity: null,
        deliveryStats: { total: 0, sent: 0, failed: 0, pending: 0, failureRate: 0 },
        recentFailures: [],
      };
    }
  });

  const data = await Promise.all(healthPromises);

  return NextResponse.json({ success: true, data });
}

export async function PATCH(request: NextRequest) {
  const session = await getSession();
  const deny = requireSuperAdmin(session);
  if (deny) return deny;

  const body = await request.json();
  const { brokerageId, twilioFromNumber, action } = body;

  if (!brokerageId) {
    return NextResponse.json(
      { success: false, error: { code: "MISSING_PARAM", message: "brokerageId required" } },
      { status: 400 }
    );
  }

  try {
    if (action === "release" || (!twilioFromNumber && !action)) {
      const released = await releaseNumber(brokerageId);
      if (!released) {
        return NextResponse.json(
          { success: false, error: { code: "RELEASE_FAILED", message: "No number to release or release failed. The number may not be provisioned." } },
          { status: 400 }
        );
      }

      await db.insert(ownerAuditLog).values({
        actorUserId: session!.userId,
        action: "release_number",
        brokerageId,
        metadata: { twilioFromNumber: null },
      });

      return NextResponse.json({ success: true, message: "Number released successfully" });
    }

    if (action === "assign" || twilioFromNumber) {
      if (!twilioFromNumber || typeof twilioFromNumber !== "string") {
        return NextResponse.json(
          { success: false, error: { code: "INVALID_NUMBER", message: "A valid phone number is required for assignment" } },
          { status: 400 }
        );
      }

      const result = await assignExternalNumber(brokerageId, twilioFromNumber);

      await db.insert(ownerAuditLog).values({
        actorUserId: session!.userId,
        action: "assign_number",
        brokerageId,
        metadata: {
          twilioFromNumber: result.phoneNumber,
          numberSid: result.sid,
          webhookConfigured: result.webhookConfigured,
        },
      });

      return NextResponse.json({
        success: true,
        data: result,
        warnings: !result.webhookConfigured
          ? ["Number assigned but webhooks could not be configured. The number may not be in your Twilio account. SMS will not work until webhooks are configured."]
          : undefined,
      });
    }

    return NextResponse.json(
      { success: false, error: { code: "INVALID_ACTION", message: "Specify action: 'assign' or 'release'" } },
      { status: 400 }
    );
  } catch (e) {
    const message = e instanceof Error ? e.message : "Operation failed";
    console.error("[owner/numbers PATCH]", e);
    return NextResponse.json(
      { success: false, error: { code: "OPERATION_FAILED", message } },
      { status: 400 }
    );
  }
}
