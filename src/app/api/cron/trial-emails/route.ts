import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { brokerages, leads, users } from "@/lib/db/schema";
import { eq, and, gte, sql } from "drizzle-orm";
import { validateCronSecret } from "@/lib/cron-auth";
import { isCronOverlapSkipped, withCronHeartbeat } from "@/lib/cron-heartbeat";
import {
  sendTrialDay3Email,
  sendTrialDay7Email,
  sendTrialDay10Email,
  sendTrialDay12Email,
  sendTrialExpiredEmail,
} from "@/lib/trialEmails";

export const dynamic = "force-dynamic";

type TrialEmailKey = "day3" | "day7" | "day10" | "day12" | "expired";

function daysBetween(start: Date, now: Date): number {
  return Math.floor((now.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
}

async function getOwnerEmail(brokerageId: string): Promise<string | null> {
  const ownerRows = await db
    .select({ email: users.email })
    .from(users)
    .where(and(eq(users.brokerageId, brokerageId), eq(users.role, "owner")))
    .limit(1);

  if (ownerRows.length > 0 && ownerRows[0].email) return ownerRows[0].email;

  const anyUser = await db
    .select({ email: users.email })
    .from(users)
    .where(eq(users.brokerageId, brokerageId))
    .limit(1);

  return anyUser[0]?.email ?? null;
}

async function getLeadCounts(
  brokerageId: string,
  since: Date
): Promise<{ total: number; qualified: number }> {
  const rows = await db
    .select({
      total: sql<number>`count(*)`,
      qualified: sql<number>`count(*) filter (where ${leads.status} = 'qualified')`,
    })
    .from(leads)
    .where(and(eq(leads.brokerageId, brokerageId), gte(leads.createdAt, since)));

  return {
    total: Number(rows[0]?.total ?? 0),
    qualified: Number(rows[0]?.qualified ?? 0),
  };
}

export async function GET(req: NextRequest) {
  const deny = validateCronSecret(req);
  if (deny) return deny;

  try {
    const result = await withCronHeartbeat("trial-emails", () => runTrialEmails());
    if (isCronOverlapSkipped(result)) return NextResponse.json({ success: true, ...result });
    return result;
  } catch (err) {
    console.error("[cron/trial-emails] Error:", err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 },
    );
  }
}

async function runTrialEmails() {
  try {
    const trialingBrokerages = await db
      .select()
      .from(brokerages)
      .where(eq(brokerages.subscriptionStatus, "trialing"));

    const now = new Date();
    let sent = 0;
    let skipped = 0;
    const errors: string[] = [];

    for (const brok of trialingBrokerages) {
      if (!brok.trialStartDate) {
        skipped++;
        continue;
      }

      const sentEmails: TrialEmailKey[] = Array.isArray(brok.trialEmailsSent)
        ? (brok.trialEmailsSent as TrialEmailKey[])
        : [];
      const daysSinceStart = daysBetween(brok.trialStartDate, now);
      const trialExpired = brok.trialEndDate ? brok.trialEndDate < now : daysSinceStart >= 14;

      let emailToSend: TrialEmailKey | null = null;

      if (trialExpired && !sentEmails.includes("expired")) {
        emailToSend = "expired";
      } else if (daysSinceStart >= 12 && !sentEmails.includes("day12")) {
        emailToSend = "day12";
      } else if (daysSinceStart >= 10 && !sentEmails.includes("day10")) {
        emailToSend = "day10";
      } else if (daysSinceStart >= 7 && !sentEmails.includes("day7")) {
        emailToSend = "day7";
      } else if (daysSinceStart >= 3 && !sentEmails.includes("day3")) {
        emailToSend = "day3";
      }

      if (!emailToSend) {
        skipped++;
        continue;
      }

      const ownerEmail = await getOwnerEmail(brok.id);
      if (!ownerEmail) {
        skipped++;
        continue;
      }

      try {
        let result: { id: string } | null = null;

        switch (emailToSend) {
          case "day3":
            result = await sendTrialDay3Email(ownerEmail, brok.name);
            break;
          case "day7": {
            const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
            const counts = await getLeadCounts(brok.id, weekAgo);
            result = await sendTrialDay7Email(ownerEmail, brok.name, counts.total, counts.qualified);
            break;
          }
          case "day10":
            result = await sendTrialDay10Email(ownerEmail, brok.name);
            break;
          case "day12": {
            const endDate = brok.trialEndDate
              ? brok.trialEndDate.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })
              : "soon";
            result = await sendTrialDay12Email(ownerEmail, brok.name, endDate);
            break;
          }
          case "expired":
            result = await sendTrialExpiredEmail(ownerEmail, brok.name);
            break;
        }

        if (!result) {
          errors.push(`${brok.name}: ${emailToSend} send returned null (delivery failed)`);
          console.error(`[cron/trial-emails] ${emailToSend} failed for ${brok.name} — will retry next run`);
          continue;
        }

        await db
          .update(brokerages)
          .set({
            trialEmailsSent: sql`coalesce(${brokerages.trialEmailsSent}, '[]'::jsonb) || ${JSON.stringify([emailToSend])}::jsonb`,
            updatedAt: now,
          })
          .where(
            and(
              eq(brokerages.id, brok.id),
              sql`NOT (coalesce(${brokerages.trialEmailsSent}, '[]'::jsonb) @> ${JSON.stringify([emailToSend])}::jsonb)`
            )
          );

        sent++;
        console.info(`[cron/trial-emails] Sent ${emailToSend} to brokerage ${brok.id}`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`${brok.name}: ${msg}`);
        console.error(`[cron/trial-emails] Failed ${emailToSend} for ${brok.name}:`, msg);
      }
    }

    return NextResponse.json({
      success: true,
      processed: trialingBrokerages.length,
      sent,
      skipped,
      errors: errors.length > 0 ? errors : undefined,
    });
  } catch (err) {
    console.error("[cron/trial-emails] Error:", err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 }
    );
  }
}
