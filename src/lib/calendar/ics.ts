import { getAppUrl } from "@/lib/app-url";
import { humanizeCommitmentDetail } from "@/lib/humanize-status";

interface CalendarEvent {
  title: string;
  description: string;
  startTime: Date;
  endTime: Date;
  location?: string;
  organizerName?: string;
  organizerEmail?: string;
  attendeeName?: string;
  attendeeEmail?: string;
  uid?: string;
}

function formatIcsDate(date: Date): string {
  return date
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
}

function escapeIcsText(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\n/g, "\\n");
}

function foldLine(line: string): string {
  const parts: string[] = [];
  let remaining = line;
  while (remaining.length > 75) {
    parts.push(remaining.slice(0, 75));
    remaining = " " + remaining.slice(75);
  }
  parts.push(remaining);
  return parts.join("\r\n");
}

export function generateIcsEvent(event: CalendarEvent): string {
  const uid = event.uid ?? `${Date.now()}-${Math.random().toString(36).slice(2)}@leadhandler.ai`;
  const now = formatIcsDate(new Date());

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//LeadHandler.ai//Calendar//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:REQUEST",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${now}`,
    `DTSTART:${formatIcsDate(event.startTime)}`,
    `DTEND:${formatIcsDate(event.endTime)}`,
    `SUMMARY:${escapeIcsText(event.title)}`,
    `DESCRIPTION:${escapeIcsText(event.description)}`,
  ];

  if (event.location) {
    lines.push(`LOCATION:${escapeIcsText(event.location)}`);
  }

  if (event.organizerEmail) {
    const cn = event.organizerName ? `;CN=${escapeIcsText(event.organizerName)}` : "";
    lines.push(`ORGANIZER${cn}:mailto:${event.organizerEmail}`);
  }

  if (event.attendeeEmail) {
    const cn = event.attendeeName ? `;CN=${escapeIcsText(event.attendeeName)}` : "";
    lines.push(`ATTENDEE;RSVP=TRUE;PARTSTAT=NEEDS-ACTION${cn}:mailto:${event.attendeeEmail}`);
  }

  lines.push("BEGIN:VALARM");
  lines.push("TRIGGER:-PT15M");
  lines.push("ACTION:DISPLAY");
  lines.push("DESCRIPTION:Reminder: lead follow-up in 15 minutes");
  lines.push("END:VALARM");

  lines.push("BEGIN:VALARM");
  lines.push("TRIGGER:-PT1H");
  lines.push("ACTION:DISPLAY");
  lines.push("DESCRIPTION:Reminder: lead follow-up in 1 hour");
  lines.push("END:VALARM");

  lines.push("END:VEVENT");
  lines.push("END:VCALENDAR");

  return lines.map(foldLine).join("\r\n");
}

export function buildConsultationEvent(opts: {
  leadName: string;
  leadPhone: string;
  commitmentDetail: string;
  deadline: Date;
  agentName?: string;
  agentEmail?: string;
  brokerageName?: string;
  leadId: string;
  notes?: string;
}): CalendarEvent {
  const durationMs = 15 * 60 * 1000;
  const endTime = new Date(opts.deadline.getTime() + durationMs);
  const appUrl = getAppUrl();
  const scheduledDetail = humanizeCommitmentDetail(opts.commitmentDetail) || opts.commitmentDetail;

  const descriptionParts = [
    "LeadHandler follow-up",
    `Lead: ${opts.leadName}`,
    `Phone: ${opts.leadPhone}`,
    ``,
    `Scheduled: ${scheduledDetail}`,
    opts.agentName ? `Agent: ${opts.agentName}` : "",
    ``,
    opts.notes ? `Notes: ${opts.notes}` : "",
    ``,
    `Open lead: ${appUrl}/app/lead-link?id=${encodeURIComponent(opts.leadId)}`,
  ].filter(Boolean);

  return {
    title: `Callback with ${opts.leadName}`,
    description: descriptionParts.join("\n"),
    startTime: opts.deadline,
    endTime,
    organizerName: opts.brokerageName ?? "LeadHandler",
    organizerEmail: "noreply@leadhandler.ai",
    attendeeName: opts.agentName,
    attendeeEmail: opts.agentEmail,
    uid: `lh-${opts.leadId}-${opts.deadline.getTime()}@leadhandler.ai`,
  };
}
