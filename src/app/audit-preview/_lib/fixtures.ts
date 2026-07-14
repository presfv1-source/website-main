/**
 * Static demo fixtures for the AI Audit Preview.
 *
 * Every value here is fake. Phone numbers are in the +1-555-01xx test range
 * (RFC 3966 reserved-for-fictional-use). Emails are on example.com.
 *
 * No code path inside /audit-preview reads from the database. These objects
 * are the ONLY data source the preview renders.
 */

export interface DemoLead {
  id: string;
  name: string;
  email: string;
  phone: string;
  source: string;
  sourceLabel: string;
  intent: "buyer" | "seller";
  consent: "opted_in" | "unknown" | "opted_out";
  status: string;
  statusLabel: string;
  city: string;
  state: string;
  budget: string;
  timeframe: string;
  assignedAgent: string | null;
  committedAt: string | null;
  createdAt: string;
  notes: string;
  flag?: "urgent" | "needs_review" | "delivery_issue" | "demo";
}

export const DEMO_BROKERAGE = {
  name: "Lakeside Realty Group",
  city: "Austin, TX",
  agentCount: 12,
  textingApproval: "Approved",
  textingNumber: "(512) 555-0173",
  voiceAssistant: "Active",
  websiteIntakeConnected: true,
  crmConnected: false,
} as const;

export const DEMO_LEADS: DemoLead[] = [
  {
    id: "lead-1001",
    name: "Marcus Chen",
    email: "marcus.chen@example.com",
    phone: "+15555550110",
    source: "zillow",
    sourceLabel: "Zillow",
    intent: "buyer",
    consent: "opted_in",
    status: "committed_assigned",
    statusLabel: "Committed — Assigned",
    city: "Round Rock",
    state: "TX",
    budget: "$525k–$600k",
    timeframe: "Next 60 days",
    assignedAgent: "Jordan Riley",
    committedAt: "2026-04-29T14:21:00Z",
    createdAt: "2026-04-29T13:48:00Z",
    notes: "Pre-approved. Prefers single-family, 4bd, fenced yard.",
  },
  {
    id: "lead-1002",
    name: "Priya Anand",
    email: "priya.anand@example.com",
    phone: "+15555550111",
    source: "realtor",
    sourceLabel: "Realtor.com",
    intent: "seller",
    consent: "opted_in",
    status: "qualified",
    statusLabel: "Qualified — Awaiting Agent",
    city: "Cedar Park",
    state: "TX",
    budget: "List ~$680k",
    timeframe: "Within 30 days",
    assignedAgent: null,
    committedAt: null,
    createdAt: "2026-04-30T09:12:00Z",
    notes: "Owner-occupied 3 years. Open to staging.",
    flag: "urgent",
  },
  {
    id: "lead-1003",
    name: "Devin Park",
    email: "devin.park@example.com",
    phone: "+15555550112",
    source: "website",
    sourceLabel: "Brokerage Website",
    intent: "buyer",
    consent: "opted_in",
    status: "new",
    statusLabel: "New",
    city: "Austin",
    state: "TX",
    budget: "$400k–$475k",
    timeframe: "Flexible",
    assignedAgent: null,
    committedAt: null,
    createdAt: "2026-04-30T18:02:00Z",
    notes: "Submitted via /real-estate-inquiry with consent checkbox.",
  },
  {
    id: "lead-1004",
    name: "Imported — Sandra Lopez",
    email: "sandra.lopez@example.com",
    phone: "+15555550113",
    source: "crm_import",
    sourceLabel: "CRM Import (legacy)",
    intent: "buyer",
    consent: "unknown",
    status: "needs_review",
    statusLabel: "Needs Review — Texting Permission Missing",
    city: "Pflugerville",
    state: "TX",
    budget: "$350k–$400k",
    timeframe: "Unknown",
    assignedAgent: null,
    committedAt: null,
    createdAt: "2026-04-25T11:30:00Z",
    notes: "Imported from previous CRM. Consent checkbox not captured.",
    flag: "needs_review",
  },
  {
    id: "lead-1005",
    name: "Theo Brennan",
    email: "theo.brennan@example.com",
    phone: "+15555550114",
    source: "zillow",
    sourceLabel: "Zillow",
    intent: "buyer",
    consent: "opted_in",
    status: "committed_unassigned",
    statusLabel: "Committed — Needs Agent (Urgent)",
    city: "Georgetown",
    state: "TX",
    budget: "$700k+",
    timeframe: "This week",
    assignedAgent: null,
    committedAt: "2026-04-30T22:14:00Z",
    createdAt: "2026-04-30T21:55:00Z",
    notes: "Cash buyer, relocating from CA. Asked for showing this weekend.",
    flag: "urgent",
  },
  {
    id: "lead-1006",
    name: "Renee Caldwell",
    email: "renee.caldwell@example.com",
    phone: "+15555550115",
    source: "realtor",
    sourceLabel: "Realtor.com",
    intent: "seller",
    consent: "opted_out",
    status: "do_not_contact",
    statusLabel: "Do Not Contact (Opted Out)",
    city: "Austin",
    state: "TX",
    budget: "—",
    timeframe: "—",
    assignedAgent: null,
    committedAt: null,
    createdAt: "2026-04-22T08:10:00Z",
    notes: "Replied STOP on 2026-04-23. No further outreach permitted.",
  },
  {
    id: "lead-1007",
    name: "Failed Outreach — Kai Watanabe",
    email: "kai.watanabe@example.com",
    phone: "+15555550116",
    source: "website",
    sourceLabel: "Brokerage Website",
    intent: "buyer",
    consent: "opted_in",
    status: "delivery_issue",
    statusLabel: "Message Couldn't Be Delivered",
    city: "Buda",
    state: "TX",
    budget: "$300k–$340k",
    timeframe: "Next 90 days",
    assignedAgent: "Jordan Riley",
    committedAt: null,
    createdAt: "2026-04-28T16:45:00Z",
    notes: "Last text returned a delivery error. Retry queued.",
    flag: "delivery_issue",
  },
  {
    id: "lead-1099",
    name: "DEMO — Test Lead",
    email: "demo@example.com",
    phone: "+15005550006",
    source: "demo",
    sourceLabel: "Demo / Test",
    intent: "buyer",
    consent: "opted_in",
    status: "demo",
    statusLabel: "Demo Lead (sandbox)",
    city: "Test City",
    state: "TX",
    budget: "—",
    timeframe: "—",
    assignedAgent: null,
    committedAt: null,
    createdAt: "2026-04-20T12:00:00Z",
    notes: "Sandbox lead — outbound goes to Twilio test sentinel only.",
    flag: "demo",
  },
];

export const DEMO_AGENTS = [
  {
    id: "agent-1",
    name: "Jordan Riley",
    email: "jordan@example.com",
    activeLeads: 6,
    capacityPerDay: 8,
    weight: 7,
    status: "active",
    lastActivity: "12 minutes ago",
  },
  {
    id: "agent-2",
    name: "Sam Okafor",
    email: "sam@example.com",
    activeLeads: 4,
    capacityPerDay: 6,
    weight: 5,
    status: "active",
    lastActivity: "2 hours ago",
  },
  {
    id: "agent-3",
    name: "Alex Park",
    email: "alex@example.com",
    activeLeads: 0,
    capacityPerDay: 4,
    weight: 3,
    status: "invited",
    lastActivity: "Hasn't signed in yet",
  },
  {
    id: "agent-4",
    name: "Morgan Diaz",
    email: "morgan@example.com",
    activeLeads: 8,
    capacityPerDay: 8,
    weight: 6,
    status: "at_capacity",
    lastActivity: "23 minutes ago",
  },
];

export const DEMO_TASKS = [
  {
    id: "task-1",
    leadId: "lead-1001",
    leadName: "Marcus Chen",
    type: "first_call",
    label: "First call within commitment window",
    dueAt: "2026-04-30T19:00:00Z",
    status: "overdue",
    assignedTo: "Jordan Riley",
  },
  {
    id: "task-2",
    leadId: "lead-1005",
    leadName: "Theo Brennan",
    type: "claim",
    label: "Urgent: claim or release",
    dueAt: "2026-05-01T05:00:00Z",
    status: "due_soon",
    assignedTo: null,
  },
  {
    id: "task-3",
    leadId: "lead-1007",
    leadName: "Kai Watanabe",
    type: "retry_outreach",
    label: "Review failed delivery and retry",
    dueAt: "2026-05-01T14:00:00Z",
    status: "open",
    assignedTo: "Jordan Riley",
  },
];

export const DEMO_TIMELINE = [
  { id: "evt-1", at: "2026-04-29T13:48:00Z", kind: "lead_received", text: "Lead received from Zillow." },
  { id: "evt-2", at: "2026-04-29T13:48:30Z", kind: "consent_check", text: "Texting permission verified." },
  { id: "evt-3", at: "2026-04-29T13:49:00Z", kind: "ai_outreach", text: "AI sent qualifying text." },
  { id: "evt-4", at: "2026-04-29T13:55:00Z", kind: "lead_reply", text: "Lead replied: confirmed budget and timeframe." },
  { id: "evt-5", at: "2026-04-29T14:21:00Z", kind: "committed", text: "Lead committed. Routed to Jordan Riley." },
  { id: "evt-6", at: "2026-04-29T14:21:30Z", kind: "handoff", text: "Handoff packet delivered to Jordan via SMS + email." },
];

export const DEMO_HANDOFF_PACKET = {
  summary:
    "Pre-approved buyer relocating within Round Rock area. Looking for 4bd single-family with a fenced yard, $525k–$600k. Wants to tour this weekend.",
  budget: "$525k–$600k",
  timeframe: "Next 60 days",
  intent: "buyer",
  preapproval: "Yes (Lakeside Mortgage)",
  bestTimeToReach: "Weekday evenings after 6pm CT",
  preferredChannel: "Text first, then call",
  redFlags: "None detected",
};

export const DEMO_TRUST_CENTER = {
  textingApproval: { label: "Texting Approval", status: "ready", detail: "Approved on 2026-04-12" },
  sendingNumber: { label: "Texting Number", status: "ready", detail: "(512) 555-0173" },
  voiceAssistant: { label: "Voice Assistant", status: "ready", detail: "Active for inbound and outbound" },
  websiteIntake: { label: "Website Lead Intake", status: "ready", detail: "Connected" },
  crmConnection: { label: "CRM Connection", status: "optional", detail: "Not connected (optional)" },
  consentCapture: { label: "Texting Permission Capture", status: "ready", detail: "Required on all intake forms" },
  quietHours: { label: "Quiet Hours", status: "ready", detail: "8am – 8pm Central" },
  optOutHandling: { label: "Opt-Out Handling", status: "ready", detail: "STOP/HELP keywords honored automatically" },
};

export const DEMO_AGENT_VIEW_LEADS = [
  DEMO_LEADS[0],
  DEMO_LEADS[6],
];

export function findLeadByState(state: string | undefined): DemoLead {
  switch (state) {
    case "committed-assigned":
      return DEMO_LEADS[0]!;
    case "committed-unassigned":
      return DEMO_LEADS[4]!;
    case "needs-review":
      return DEMO_LEADS[3]!;
    case "delivery-issue":
      return DEMO_LEADS[6]!;
    case "opted-out":
      return DEMO_LEADS[5]!;
    default:
      return DEMO_LEADS[0]!;
  }
}
