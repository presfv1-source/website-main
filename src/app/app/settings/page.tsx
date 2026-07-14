import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getSession, getDemoEnabled } from "@/lib/auth";
import { getDemoBrokerage, getDemoAgents } from "@/lib/demo/data";
import { Skeleton } from "@/components/ui/skeleton";
import type { Agent, Brokerage } from "@/lib/types";
import { SettingsPageContent } from "./SettingsPageContent";
import { env } from "@/lib/env.mjs";
import { resolveBrokerage, getAgentsForBrokerage } from "@/lib/db/queries";

async function SettingsContent() {
  const session = await getSession();
  const demoEnabled = await getDemoEnabled(session);

  if (!demoEnabled) {
    const { requireAppRouteAccess } = await import("@/lib/guards");
    const target = requireAppRouteAccess("/app/settings", session);
    if (target) redirect(target);
  }

  let brokerage: Brokerage;
  if (demoEnabled) {
    brokerage = getDemoBrokerage();
  } else {
    const dbBrokerage = await resolveBrokerage(session!.userId);
    brokerage = {
      id: dbBrokerage.id,
      name: dbBrokerage.name,
      timezone: dbBrokerage.timezone ?? "America/Chicago",
      phone: dbBrokerage.twilioFromNumber ?? undefined,
      twilioFromNumber: dbBrokerage.twilioFromNumber ?? undefined,
      twilioMessagingServiceSid: dbBrokerage.twilioMessagingServiceSid ?? null,
      aiProvider: dbBrokerage.aiProvider ?? "openai",
      aiModel: dbBrokerage.aiModel ?? "gpt-4o",
      routingMode: (dbBrokerage.routingMode as Brokerage["routingMode"]) ?? "round-robin",
      notifyEmailNewLead: dbBrokerage.notifyEmailNewLead ?? true,
      notifySmsHotLead: dbBrokerage.notifySmsHotLead ?? true,
      notifyDailyDigest: dbBrokerage.notifyDailyDigest ?? false,
      notifyWeeklyReport: dbBrokerage.notifyWeeklyReport ?? false,
      notifyEscalationAlerts: dbBrokerage.notifyEscalationAlerts ?? true,
      qualificationPrompt: dbBrokerage.qualificationPrompt ?? undefined,
      firstMessageTemplate: dbBrokerage.firstMessageTemplate ?? undefined,
      followUpTemplate: dbBrokerage.followUpTemplate ?? undefined,
      webhookSecret: dbBrokerage.webhookSecret ?? undefined,
      assumeConsentForCrmImports: dbBrokerage.assumeConsentForCrmImports ?? false,
      importConsentOverride: dbBrokerage.importConsentOverride ?? false,
      importConsentSource: dbBrokerage.importConsentSource ?? "",
      crmAutoWriteback: dbBrokerage.crmAutoWriteback ?? true,
      messagingHoursStart: dbBrokerage.messagingHoursStart ?? 8,
      messagingHoursEnd: dbBrokerage.messagingHoursEnd ?? 20,
      marketArea: dbBrokerage.marketArea ?? null,
      cta: dbBrokerage.cta ?? null,
      businessHours: dbBrokerage.businessHours ?? null,
      specialties: dbBrokerage.specialties ?? null,
      aiSystemPrompt: dbBrokerage.aiSystemPrompt ?? undefined,
    };
  }

  let agents: Agent[] = [];
  if (demoEnabled) {
    agents = getDemoAgents();
  } else {
    try {
      const dbAgents = await getAgentsForBrokerage(brokerage.id);
      agents = dbAgents.map((a) => ({
        id: a.id,
        name: a.name ?? "",
        email: a.email,
        phone: a.phone ?? "",
        active: a.isActive,
      }));
    } catch {
      agents = [];
    }
  }

  // Texting "configured" reflects this brokerage's own number, not the platform Twilio creds.
  // Platform creds gate sending in lib/twilio.ts; here we surface readiness to the broker.
  const brokerageHasNumber = !!(brokerage.twilioFromNumber || brokerage.twilioMessagingServiceSid);
  const stripeConfigured = !!env.server.STRIPE_SECRET_KEY?.trim();

  const isSA = session?.platformRole === "super_admin";

  return (
    <SettingsPageContent
      session={session ? { name: session.name, email: session.email, role: session.role, platformRole: session.platformRole } : null}
      brokerage={brokerage}
      agents={agents}
      demoEnabled={!!demoEnabled}
      devToolsPhone={isSA ? (process.env.TWILIO_PHONE_NUMBER || process.env.TWILIO_FROM_NUMBER || "") : ""}
      integrationStatus={{
        twilio: brokerageHasNumber,
        stripe: stripeConfigured,
      }}
    />
  );
}

export default function SettingsPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-8">
          <Skeleton className="h-10 w-32" />
          <Skeleton className="h-64 w-full rounded-2xl" />
        </div>
      }
    >
      <SettingsContent />
    </Suspense>
  );
}
