import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  agentTasks,
  leadEvents,
  leads,
  messages,
  ownerAuditLog,
  users,
} from "@/lib/db/schema";
import { getSession } from "@/lib/auth";
import { isBrokerOrAbove } from "@/lib/roles";
import { createCalendarEvent } from "@/lib/calendar/google";
import { appUrl } from "@/lib/app-url";
import { generateLeadShortId } from "@/lib/lead-short-id";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const REQUIRED_CONFIRM_TOKEN = "CREATE_CALENDAR_TEST_APPOINTMENT";

// Reserved fictional range (555-0100..555-0199), 409 = League City / Galveston
// County. Safe to display in a recording — never routes to a real subscriber.
const TEST_LEAD_AREA_CODE = "409";
const TEST_LEAD_NAME = "Jordan Ellis";
const TEST_LEAD_EMAIL = "calendar-verification-test@leadhandler.ai";
const TEST_LEAD_SOURCE = "Website / Zillow test inquiry";

function makeTestPhone(): string {
  const tail = `0${100 + Math.floor(Math.random() * 100)}`; // 0100..0199
  return `+1${TEST_LEAD_AREA_CODE}555${tail}`;
}

function oneHourFromNow(): Date {
  const d = new Date(Date.now() + 60 * 60 * 1000);
  d.setSeconds(0, 0);
  return d;
}

/**
 * Pin a Google event link to the connected account. Without `authuser`, the
 * link opens under whatever Google account is active in the browser; if that
 * isn't the connected calendar, Google shows "Could not find the requested
 * event." even though the event exists on the right calendar.
 */
function withAuthUser(htmlLink: string, email: string | null | undefined): string {
  if (!email) return htmlLink;
  const sep = htmlLink.includes("?") ? "&" : "?";
  return `${htmlLink}${sep}authuser=${encodeURIComponent(email)}`;
}

function formatForLeadHandler(d: Date, timeZone?: string | null): string {
  return d.toLocaleString("en-US", {
    timeZone: timeZone || "America/New_York",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
}

export async function POST(request: Request) {
  const session = await getSession();
  if (!session?.brokerageId || !session?.userId || !session?.dbUserId) {
    return Response.json(
      { success: false, error: { code: "UNAUTHORIZED", message: "Sign in required" } },
      { status: 401 },
    );
  }

  if (!isBrokerOrAbove(session.effectiveRole ?? session.role) && session.platformRole !== "super_admin") {
    return Response.json(
      {
        success: false,
        error: {
          code: "FORBIDDEN",
          message: "Calendar verification test appointments require owner access.",
        },
      },
      { status: 403 },
    );
  }

  const body = (await request.json().catch(() => ({}))) as { confirm?: unknown };
  if (body?.confirm !== REQUIRED_CONFIRM_TOKEN) {
    return Response.json(
      {
        success: false,
        error: {
          code: "CONFIRM_REQUIRED",
          message: `POST { "confirm": "${REQUIRED_CONFIRM_TOKEN}" } to create a Google Calendar verification appointment.`,
        },
      },
      { status: 400 },
    );
  }

  const [agent] = await db.select().from(users).where(eq(users.id, session.dbUserId)).limit(1);
  if (!agent || agent.brokerageId !== session.brokerageId) {
    return Response.json(
      {
        success: false,
        error: {
          code: "USER_NOT_FOUND",
          message: "Could not find the signed-in LeadHandler user for this brokerage.",
        },
      },
      { status: 404 },
    );
  }

  if (!agent.calendarConnected || agent.calendarProvider !== "google") {
    return Response.json(
      {
        success: false,
        error: {
          code: "CALENDAR_NOT_CONNECTED",
          message: "Connect Google Calendar first, then create the verification appointment.",
        },
      },
      { status: 412 },
    );
  }

  const startTime = oneHourFromNow();
  const endTime = new Date(startTime.getTime() + 15 * 60 * 1000);
  const displayTime = formatForLeadHandler(startTime, agent.timezone);
  const phone = makeTestPhone();

  const leadSummary =
    "Buyer looking in League City/Webster, budget $550k-$650k, moving within 60 days, wants agent follow-up. No current agent.";

  const [lead] = await db
    .insert(leads)
    .values({
      brokerageId: session.brokerageId,
      phone,
      shortId: generateLeadShortId(),
      name: TEST_LEAD_NAME,
      email: TEST_LEAD_EMAIL,
      source: TEST_LEAD_SOURCE,
      sourceDetail: "Synthetic owner-created test lead for Google OAuth verification video",
      status: "appointment",
      assignedAgentId: agent.id,
      assignedAt: new Date(),
      autoAssigned: false,
      aiScore: 92,
      aiConfidence: "high",
      aiSummary: leadSummary,
      budget: "$550k-$650k",
      timeline: "30-60 days",
      conversationState: "committed",
      ownershipState: "human_owned",
      ownershipChangedAt: new Date(),
      ownershipChangedBy: agent.id,
      consentedAt: new Date(),
      consentStatus: "explicit",
      consentSource: "qa_calendar",
      sendingPhoneNumber: phone,
      appointmentBookedAt: startTime,
      tags: ["test-lead", "calendar-verification", "buyer"],
      metadata: {
        testLead: true,
        calendarVerification: true,
        leadType: "buyer",
        area: "League City / Webster",
        nextStep: "15-minute agent callback",
        committedAt: startTime.toISOString(),
        commitmentVerified: true,
        commitmentLanguage: "confirmed_consult",
        appointmentDate: startTime.toISOString(),
      },
      isTest: true,
      updatedAt: new Date(),
    })
    .returning({ id: leads.id });

  await db.insert(messages).values([
    {
      leadId: lead.id,
      brokerageId: session.brokerageId,
      direction: "inbound",
      body: "Hi, I saw a few listings in League City and Webster on Zillow. Looking to buy in the next month or two — can someone help?",
      fromNumber: phone,
      toNumber: phone,
      metadata: { testLead: true, calendarVerification: true },
      createdAt: new Date(Date.now() - 9 * 60 * 1000),
    },
    {
      leadId: lead.id,
      brokerageId: session.brokerageId,
      direction: "outbound",
      body: "Happy to help, Jordan! To point you to the right homes — what's your budget range, and do you already have an agent?",
      fromNumber: phone,
      toNumber: phone,
      isAiGenerated: true,
      metadata: { testLead: true, calendarVerification: true },
      createdAt: new Date(Date.now() - 7 * 60 * 1000),
    },
    {
      leadId: lead.id,
      brokerageId: session.brokerageId,
      direction: "inbound",
      body: "Around $550k to $650k, hoping to move within 60 days. No agent yet — that's why I reached out.",
      fromNumber: phone,
      toNumber: phone,
      metadata: { testLead: true, calendarVerification: true },
      createdAt: new Date(Date.now() - 5 * 60 * 1000),
    },
    {
      leadId: lead.id,
      brokerageId: session.brokerageId,
      direction: "outbound",
      body: `Perfect — I booked a 15-minute callback with one of our agents for ${displayTime}. They'll call this number to go over League City/Webster options in your budget.`,
      fromNumber: phone,
      toNumber: phone,
      isAiGenerated: true,
      metadata: { testLead: true, calendarVerification: true },
      createdAt: new Date(Date.now() - 2 * 60 * 1000),
    },
  ]);

  const commitmentDetail = `confirmed_consult: ${displayTime}`;
  const [task] = await db
    .insert(agentTasks)
    .values({
      brokerageId: session.brokerageId,
      leadId: lead.id,
      agentId: agent.id,
      taskType: "consult",
      commitmentDetail,
      commitmentSource: "calendar_verified",
      commitmentType: "confirmed_consult",
      deadline: startTime,
      escalationAt: new Date(startTime.getTime() + 15 * 60 * 1000),
      status: "pending",
      leadConfirmationSentAt: new Date(),
      agentHandoffNotifiedAt: new Date(),
      updatedAt: new Date(),
    })
    .returning({ id: agentTasks.id });

  const leadLink = appUrl(`/app/leads/${lead.id}`);
  const calendarDescription = [
    `Lead: ${TEST_LEAD_NAME}`,
    `Phone: ${phone}`,
    `Email: ${TEST_LEAD_EMAIL}`,
    `Lead source: ${TEST_LEAD_SOURCE}`,
    `Qualified by: LeadHandler AI assistant`,
    `Next step: 15-minute agent callback`,
    ``,
    `Summary: Buyer looking in League City/Webster, budget $550k-$650k, moving within 60 days, wants agent follow-up.`,
    ``,
    `Key facts:`,
    `- Buyer lead`,
    `- Budget: $550k-$650k`,
    `- Timeline: 30-60 days`,
    `- Area: League City / Webster`,
    `- No current agent`,
    ``,
    `LeadHandler link: ${leadLink}`,
    ``,
    `Note: Synthetic test lead created for Google OAuth verification. No real SMS was sent.`,
  ].join("\n");

  const calendarResult = await createCalendarEvent({
    userId: agent.id,
    title: `LeadHandler: Buyer Consult - ${TEST_LEAD_NAME} (Test)`,
    description: calendarDescription,
    location: "Phone callback - agent calls test lead",
    startTime,
    endTime,
  });

  if (!calendarResult.success || !calendarResult.eventId || !calendarResult.htmlLink) {
    await db.insert(leadEvents).values({
      brokerageId: session.brokerageId,
      leadId: lead.id,
      type: "calendar.error",
      actor: "system",
      metadata: { reason: "verification_test_create_failed", at: startTime.toISOString() },
    });

    return Response.json(
      {
        success: false,
        error: {
          code: "CALENDAR_CREATE_FAILED",
          message: "Lead was created, but Google Calendar event creation failed.",
        },
        data: { leadId: lead.id, taskId: task.id },
      },
      { status: 502 },
    );
  }

  await db.update(agentTasks).set({
    calendarEventId: calendarResult.eventId,
    updatedAt: new Date(),
  }).where(eq(agentTasks.id, task.id));

  await db.insert(leadEvents).values([
    {
      brokerageId: session.brokerageId,
      leadId: lead.id,
      type: "lead.created",
      actor: "system",
      metadata: { source: "calendar_verification_test", testLead: true },
    },
    {
      brokerageId: session.brokerageId,
      leadId: lead.id,
      type: "calendar.created",
      actor: "system",
      metadata: {
        eventId: calendarResult.eventId,
        htmlLink: calendarResult.htmlLink ?? null,
        startTime: startTime.toISOString(),
      },
    },
  ]);

  await db.insert(ownerAuditLog).values({
    actorUserId: session.userId,
    action: "owner.qa.calendar_verification_appointment.create",
    brokerageId: session.brokerageId,
    metadata: {
      leadId: lead.id,
      taskId: task.id,
      calendarEventId: calendarResult.eventId,
      startTime: startTime.toISOString(),
    },
  });

  return Response.json({
    success: true,
    data: {
      leadId: lead.id,
      leadName: TEST_LEAD_NAME,
      phone,
      appointmentTime: startTime.toISOString(),
      appointmentTimeDisplay: displayTime,
      timeline: [
        {
          step: "lead_created",
          at: new Date().toISOString(),
          detail: `Synthetic test lead "${TEST_LEAD_NAME}" created (League City/Webster buyer).`,
        },
        {
          step: "calendar_event_created",
          at: new Date().toISOString(),
          detail: `Google Calendar event created for ${displayTime}.`,
        },
      ],
      pipelineResult: { success: true },
      task: {
        id: task.id,
        taskType: "consult",
        agentId: agent.id,
        deadline: startTime.toISOString(),
        escalationAt: new Date(startTime.getTime() + 15 * 60 * 1000).toISOString(),
        status: "pending",
      },
      calendarEvent: {
        id: calendarResult.eventId,
        htmlLink: withAuthUser(calendarResult.htmlLink, agent.calendarEmail),
        startTime: startTime.toISOString(),
        endTime: endTime.toISOString(),
      },
    },
  });
}
