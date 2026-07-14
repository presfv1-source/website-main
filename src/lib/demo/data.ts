import type {
  ActivityItem,
  Agent,
  Brokerage,
  DashboardStats,
  Lead,
  Message,
  Insight,
  Role,
} from "@/lib/types";
import {
  getAgentNames,
  randomEmail,
  randomHoustonNeighborhood,
  randomLeadStatus,
  randomName,
  randomPhone,
  randomRecentDate,
  randomSource,
  randomTimeOfDay,
  seededRandom,
  HOUSTON_NEIGHBORHOODS,
  pick,
} from "./seed";

const BROKERAGE: Brokerage = {
  id: "brokerage-1",
  name: "Houston Premier Realty",
  timezone: "America/Chicago",
  address: "5000 Kirby Dr, Houston, TX 77098",
  phone: "+17135551234",
  createdAt: "2024-01-15T00:00:00Z",
  plan: "pro",
  maxAgents: 10,
  routingMode: "round-robin",
  marketArea: "Houston, TX",
  specialties: "Luxury homes, first-time buyers, relocation",
  cta: "Schedule a free consultation",
};

let agentsCache: Agent[] | null = null;
let leadsCache: Lead[] | null = null;
const messagesCache: Map<string, Message[]> = new Map();
const insightsCache: Map<string, Insight[]> = new Map();

const FIXED_AGENT_NAMES = ["Marcus Webb", "Diana Salinas", "Kyle Patterson", "Sarah Mitchell", "Ashley Chen", "Tyler Brooks"];

const INTENTS = ["buying", "selling", "renting", "investing"] as const;
const BUDGETS = ["$250k-$300k", "$300k-$400k", "$400k-$500k", "$500k-$650k", "$650k-$800k", "$350k", "$425k", "$275k"];
const TIMELINES = ["30 days", "60 days", "90 days", "this summer", "next month", "ASAP", "6 months", "end of year"];
const FINANCING_OPTIONS = ["pre-approved", "working with lender", "not yet", "cash", "VA loan"];

function buildAgents(): Agent[] {
  if (agentsCache) return agentsCache;
  const seedNames = getAgentNames();
  agentsCache = seedNames.map((name, i) => {
    const id = `agent-${i + 1}`;
    const displayName = i < FIXED_AGENT_NAMES.length ? FIXED_AGENT_NAMES[i] : name;
    const email = randomEmail(displayName, id);
    const phone = randomPhone(id);
    const r = seededRandom(id + "active");
    const active = i < 3 ? true : r > 0.2;
    const routingWeight = i < 4 ? [5, 4, 3, 2][i] : Math.min(10, Math.max(1, Math.floor(seededRandom(id + "w") * 10)));
    return {
      id,
      name: displayName,
      email,
      phone,
      active,
      isActive: active,
      routingPriority: i + 1,
      roundRobinWeight: routingWeight,
      routingWeight,
      avatarUrl: `https://ui-avatars.com/api/?name=${encodeURIComponent(displayName)}&background=6366f1&color=fff`,
      brokerageId: BROKERAGE.id,
      metrics: {
        leadsAssigned: 0,
        qualifiedCount: 0,
        appointmentsSet: 0,
        closedCount: 0,
      },
      createdAt: "2024-01-15T00:00:00Z",
    };
  });
  return agentsCache;
}

function computeAgentMetricsFromLeads(leads: Lead[], agents: Agent[]): void {
  for (const agent of agents) {
    const assigned = leads.filter((l) => l.assignedTo === agent.id);
    agent.metrics = {
      leadsAssigned: assigned.length,
      qualifiedCount: assigned.filter(
        (l) => l.status === "qualified" || l.status === "appointment"
      ).length,
      appointmentsSet: assigned.filter((l) => l.status === "appointment").length,
      closedCount: assigned.filter((l) => l.status === "closed").length,
    };
  }
}

function buildLeads(): Lead[] {
  if (leadsCache) return leadsCache;
  const agents = buildAgents();
  const leads: Lead[] = [];
  for (let i = 0; i < 65; i++) {
    const id = `lead-${i + 1}`;
    const name = randomName(id);
    const status = randomLeadStatus(id);
    const source = randomSource(id);
    const agentIdx = Math.floor(seededRandom(id + "agent") * agents.length);
    const agent = agents[agentIdx];
    const dateStr = randomRecentDate(id, { daysBack: 30, todayWeight: 0.12 });
    const timeStr = randomTimeOfDay(id);
    const createdAt = `${dateStr}T${timeStr}:00.000Z`;
    const neighborhood = randomHoustonNeighborhood(id + "n");
    const qualScore = 20 + Math.floor(seededRandom(id + "q") * 80);

    const intent = pick(INTENTS, id + "intent");
    const budget = pick(BUDGETS, id + "budget");
    const timeline = pick(TIMELINES, id + "timeline");
    const financing = pick(FINANCING_OPTIONS, id + "fin");
    const hasAgent = seededRandom(id + "ha") > 0.7 ? "yes" : "no";

    const isComplete = status === "qualified" || status === "appointment" || status === "closed";
    const fieldCount = [neighborhood, budget, timeline].filter(Boolean).length;
    const isQualified = isComplete || (intent === "buying" && fieldCount >= 2);

    let aiSummary: string | null = null;
    if (i % 3 === 0 || isComplete) {
      const parts: string[] = [];
      parts.push(`${intent.charAt(0).toUpperCase() + intent.slice(1)} lead`);
      if (neighborhood) parts.push(`interested in ${neighborhood}`);
      if (budget) parts.push(`budget ${budget}`);
      if (timeline) parts.push(`timeline ${timeline}`);
      if (financing !== "not yet") parts.push(`financing: ${financing}`);
      if (isQualified) parts.push("Qualified — ready for agent handoff.");
      else parts.push(qualScore > 60 ? "Progressing well." : "Early stage.");
      aiSummary = parts.join(". ");
    }

    const notes =
      i % 4 === 0
        ? `Interested in ${neighborhood}.`
        : i % 5 === 0
          ? `Note for ${name}`
          : undefined;

    leads.push({
      id,
      name,
      phone: randomPhone(id),
      email: randomEmail(name, id),
      status,
      source,
      assignedTo: agent.id,
      assignedToName: agent.name,
      assignedAgentId: agent.id,
      brokerageId: BROKERAGE.id,
      qualificationScore: qualScore,
      aiSummary,
      intent,
      area: neighborhood,
      budget,
      timeline,
      leadScore: qualScore,
      leadTemperature: qualScore > 70 ? "Hot" : qualScore > 45 ? "Warm" : "Cold",
      lastMessageAt: createdAt,
      tags: i % 5 === 0 ? ["hot"] : [],
      notes,
      createdAt,
      updatedAt: createdAt,
    });
  }
  leadsCache = leads;
  computeAgentMetricsFromLeads(leads, agents);
  return leads;
}

type Exchange = { dir: "inbound" | "outbound"; body: string; senderType: "lead" | "ai" | "agent" };

function buildConversationForLead(lead: Lead): Exchange[] {
  const firstName = lead.name.split(" ")[0];
  const source = lead.source || "Zillow";
  const area = lead.area || randomHoustonNeighborhood(lead.id + "area");
  const budget = lead.budget || "$350k";
  const timeline = lead.timeline || "60 days";
  const intent = lead.intent || "buying";

  const isComplete = lead.status === "qualified" || lead.status === "appointment" || lead.status === "closed";
  const isLost = lead.status === "lost";
  const r = seededRandom(lead.id + "conv");
  const v = Math.floor(r * 5);

  if (isLost) {
    if (v < 2) {
      return [
        { dir: "inbound", body: `saw your listing on ${source}`, senderType: "lead" },
        { dir: "outbound", body: `hey ${firstName}. are you looking to buy?`, senderType: "ai" },
        { dir: "inbound", body: "stop", senderType: "lead" },
        { dir: "outbound", body: "got it, you've been removed from our messages. have a good one.", senderType: "ai" },
      ];
    }
    return [
      { dir: "inbound", body: "is this still available", senderType: "lead" },
      { dir: "outbound", body: `hey ${firstName}. are you looking to buy?`, senderType: "ai" },
      { dir: "inbound", body: "just looking. not ready yet", senderType: "lead" },
      { dir: "outbound", body: "no worries. feel free to reach out when you're ready.", senderType: "ai" },
    ];
  }

  if (isComplete) {
    const handoffs = [
      "awesome, i've got everything i need. i'll have one of our agents reach out to you.",
      "great, let me send this over to my colleague and they'll be in touch shortly.",
      "sounds good, let me get you over to one of our agents. they'll text you shortly.",
      "perfect, let me pass this along to the team. someone will reach out to you soon.",
      "great, i'll pass this over to my colleague and they'll reach out to you shortly.",
    ];
    const handoff = handoffs[v % handoffs.length];

    const needsHumanHandoffs = [
      "good question — let me get one of our agents on this. they'll text you.",
      "let me have someone from the team help you with that. they'll reach out shortly.",
      "i'll get one of our agents to help with that. they'll be in touch soon.",
    ];

    if (intent === "selling") {
      return [
        { dir: "inbound", body: "thinking about selling my house", senderType: "lead" },
        { dir: "outbound", body: "got it. are you looking to sell soon or just exploring?", senderType: "ai" },
        { dir: "inbound", body: "probably in the next couple months", senderType: "lead" },
        { dir: "outbound", body: "makes sense. what area is the property in?", senderType: "ai" },
        { dir: "inbound", body: area, senderType: "lead" },
        { dir: "outbound", body: "nice area. do you have a price in mind?", senderType: "ai" },
        { dir: "inbound", body: `around ${budget}`, senderType: "lead" },
        { dir: "outbound", body: "got it. do you still owe on the mortgage or is it paid off?", senderType: "ai" },
        { dir: "inbound", body: "still owe some", senderType: "lead" },
        { dir: "outbound", body: "no problem. are you working with an agent already?", senderType: "ai" },
        { dir: "inbound", body: "no not yet", senderType: "lead" },
        { dir: "outbound", body: handoff, senderType: "ai" },
      ];
    }
    if (intent === "renting") {
      return [
        { dir: "inbound", body: "looking for a rental", senderType: "lead" },
        { dir: "outbound", body: `hey ${firstName}. what area are you looking in?`, senderType: "ai" },
        { dir: "inbound", body: area, senderType: "lead" },
        { dir: "outbound", body: "nice. what's your budget for rent?", senderType: "ai" },
        { dir: "inbound", body: `around $2k/mo`, senderType: "lead" },
        { dir: "outbound", body: "got it. when do you need to move by?", senderType: "ai" },
        { dir: "inbound", body: timeline, senderType: "lead" },
        { dir: "outbound", body: "are you working with anyone on the search?", senderType: "ai" },
        { dir: "inbound", body: "no", senderType: "lead" },
        { dir: "outbound", body: handoff, senderType: "ai" },
      ];
    }
    if (v < 2) {
      return [
        { dir: "inbound", body: `hey I'm looking to buy around ${area}. budget is ${budget}, hoping to move in about ${timeline}`, senderType: "lead" },
        { dir: "outbound", body: `hey ${firstName}. thanks for all that. are you pre-approved or working with a lender?`, senderType: "ai" },
        { dir: "inbound", body: "pre-approved with my bank", senderType: "lead" },
        { dir: "outbound", body: "nice. are you working with an agent already?", senderType: "ai" },
        { dir: "inbound", body: "no not yet", senderType: "lead" },
        { dir: "outbound", body: handoff, senderType: "ai" },
      ];
    }
    if (v === 2) {
      return [
        { dir: "inbound", body: `saw a listing on ${source}`, senderType: "lead" },
        { dir: "outbound", body: `hey ${firstName}. are you looking to buy?`, senderType: "ai" },
        { dir: "inbound", body: "yeah buying", senderType: "lead" },
        { dir: "outbound", body: "nice. what area are you focused on?", senderType: "ai" },
        { dir: "inbound", body: `${area}`, senderType: "lead" },
        { dir: "outbound", body: "solid area. what's your budget?", senderType: "ai" },
        { dir: "inbound", body: `around ${budget}`, senderType: "lead" },
        { dir: "outbound", body: "got it. how soon are you looking to move?", senderType: "ai" },
        { dir: "inbound", body: timeline, senderType: "lead" },
        { dir: "outbound", body: "are you pre-approved or still working on that?", senderType: "ai" },
        { dir: "inbound", body: "pre-approved already", senderType: "lead" },
        { dir: "outbound", body: "are you working with an agent?", senderType: "ai" },
        { dir: "inbound", body: "no", senderType: "lead" },
        { dir: "outbound", body: handoff, senderType: "ai" },
      ];
    }
    if (v === 3) {
      return [
        { dir: "inbound", body: `can I see the house on ${area}?`, senderType: "lead" },
        { dir: "outbound", body: needsHumanHandoffs[0], senderType: "ai" },
      ];
    }
    return [
      { dir: "inbound", body: `saw a listing on ${source}`, senderType: "lead" },
      { dir: "outbound", body: `hey ${firstName}. are you looking to buy?`, senderType: "ai" },
      { dir: "inbound", body: `yeah, looking around ${area}. budget around ${budget}`, senderType: "lead" },
      { dir: "outbound", body: "nice. how soon are you looking to move?", senderType: "ai" },
      { dir: "inbound", body: timeline, senderType: "lead" },
      { dir: "outbound", body: "are you pre-approved or working with a lender?", senderType: "ai" },
      { dir: "inbound", body: "pre-approved", senderType: "lead" },
      { dir: "outbound", body: "are you working with an agent already?", senderType: "ai" },
      { dir: "inbound", body: "no", senderType: "lead" },
      { dir: "outbound", body: handoff, senderType: "ai" },
    ];
  }

  if (v === 0) {
    return [
      { dir: "inbound", body: `is this home still available?`, senderType: "lead" },
      { dir: "outbound", body: `hey ${firstName}. yes it is. are you looking to buy?`, senderType: "ai" },
    ];
  }

  if (v === 1) {
    return [
      { dir: "inbound", body: `saw this on ${source}`, senderType: "lead" },
      { dir: "outbound", body: `hey ${firstName}. are you looking to buy or just browsing?`, senderType: "ai" },
      { dir: "inbound", body: "looking to buy", senderType: "lead" },
      { dir: "outbound", body: "nice. what area are you interested in?", senderType: "ai" },
    ];
  }

  if (v === 2) {
    return [
      { dir: "inbound", body: `interested in ${area}`, senderType: "lead" },
      { dir: "outbound", body: `hey ${firstName}. are you looking to buy?`, senderType: "ai" },
      { dir: "inbound", body: "yes", senderType: "lead" },
      { dir: "outbound", body: "nice. what's your budget?", senderType: "ai" },
      { dir: "inbound", body: `around ${budget}`, senderType: "lead" },
      { dir: "outbound", body: "got it. how soon are you looking to move?", senderType: "ai" },
    ];
  }

  if (v === 3) {
    return [
      { dir: "inbound", body: `hey I'm interested in buying around ${area}`, senderType: "lead" },
      { dir: "outbound", body: `hey ${firstName}. what's your budget looking like?`, senderType: "ai" },
      { dir: "inbound", body: budget, senderType: "lead" },
      { dir: "outbound", body: "got it. how soon do you need to move?", senderType: "ai" },
      { dir: "inbound", body: timeline, senderType: "lead" },
      { dir: "outbound", body: "are you pre-approved or working with a lender?", senderType: "ai" },
    ];
  }

  return [
    { dir: "inbound", body: `hey saw something on ${source}`, senderType: "lead" },
    { dir: "outbound", body: `hey ${firstName}. are you looking to buy or just browsing?`, senderType: "ai" },
    { dir: "inbound", body: `looking to ${intent}`, senderType: "lead" },
    { dir: "outbound", body: "got it. what area are you interested in?", senderType: "ai" },
    { dir: "inbound", body: area, senderType: "lead" },
    { dir: "outbound", body: "nice. what's your price range?", senderType: "ai" },
    { dir: "inbound", body: budget, senderType: "lead" },
    { dir: "outbound", body: "and how soon are you looking to make a move?", senderType: "ai" },
  ];
}

function buildMessagesForLead(leadId: string): Message[] {
  const cached = messagesCache.get(leadId);
  if (cached) return cached;
  const leads = buildLeads();
  const lead = leads.find((l) => l.id === leadId);
  if (!lead) return [];

  const exchanges = buildConversationForLead(lead);
  const msgs: Message[] = [];
  const now = Date.now();
  const total = exchanges.length;

  for (let i = 0; i < total; i++) {
    const ex = exchanges[i];
    const isInbound = ex.dir === "inbound";
    const prevIsInbound = i > 0 && exchanges[i - 1].dir === "inbound";
    const gapFromEnd = (total - i) * (12 * 60 * 1000);
    const jitter = seededRandom(leadId + "msgT" + i) * (5 * 60 * 1000);
    const aiDelay = !isInbound && prevIsInbound ? (8000 + seededRandom(leadId + "ai" + i) * 22000) : 0;

    msgs.push({
      id: `msg-${leadId}-${i}`,
      direction: ex.dir,
      body: ex.body,
      createdAt: new Date(now - gapFromEnd + jitter + aiDelay).toISOString(),
      leadId,
      senderType: ex.senderType,
      agentId: ex.senderType === "agent" ? (lead.assignedTo ?? null) : null,
      read: ex.dir === "outbound",
    });
  }

  msgs.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  messagesCache.set(leadId, msgs);
  return msgs;
}

/**
 * Demo mode — append a broker/agent outbound message to the in-memory
 * demo thread so the drawer composer works end-to-end without Twilio or
 * a database (UI pass 2026-06-12). Resets with the server process.
 */
export function appendDemoOutboundMessage(leadId: string, body: string): Message {
  const msgs = messagesCache.get(leadId) ?? buildMessagesForLead(leadId);
  const msg: Message = {
    id: `msg-${leadId}-demo-${Date.now()}`,
    direction: "outbound",
    body,
    createdAt: new Date().toISOString(),
    leadId,
    senderType: "agent",
    agentId: null,
    read: true,
  };
  msgs.push(msg);
  messagesCache.set(leadId, msgs);
  return msg;
}

export function markLeadMessagesAsRead(leadId: string): void {
  const msgs = messagesCache.get(leadId) ?? buildMessagesForLead(leadId);
  for (const m of msgs) {
    if (m.direction === "inbound") (m as Message & { read?: boolean }).read = true;
  }
  messagesCache.set(leadId, msgs);
}

function buildInsightsForLead(leadId: string): Insight[] {
  const cached = insightsCache.get(leadId);
  if (cached) return cached;
  const leads = buildLeads();
  const lead = leads.find((l) => l.id === leadId);
  const urgency = 20 + Math.floor(seededRandom(leadId) * 70);
  const isQualified = lead?.status === "qualified" || lead?.status === "appointment";
  const insights: Insight[] = [
    {
      id: `insight-${leadId}-1`,
      leadId,
      summary: isQualified
        ? `Qualified lead. ${lead?.intent ?? "Buying"} intent, budget ${lead?.budget ?? "TBD"}, area ${lead?.area ?? "TBD"}.`
        : `Lead showing interest. ${lead?.intent ? `Intent: ${lead.intent}.` : ""} Engaged via SMS.`,
      nextAction: isQualified
        ? "Connect with agent for showing"
        : urgency > 70
          ? "Follow up within 1 hour"
          : "Continue qualification — ask next question",
      urgency,
      type: "engagement",
      createdAt: new Date().toISOString(),
    },
    {
      id: `insight-${leadId}-2`,
      leadId,
      summary: lead?.area
        ? `Location preference: ${lead.area}. ${lead?.budget ? `Budget: ${lead.budget}.` : "Budget pending."}`
        : "Location and budget preferences not yet collected.",
      nextAction: lead?.area ? "Prepare matching listings" : "Ask about preferred area",
      urgency: Math.floor(urgency * 0.8),
      type: "preference",
      createdAt: new Date().toISOString(),
    },
  ];
  insightsCache.set(leadId, insights);
  return insights;
}

export function getDemoBrokerage(): Brokerage {
  return BROKERAGE;
}

export function getDemoAgents(): Agent[] {
  return buildAgents();
}

export function getDemoLeads(): Lead[] {
  return buildLeads();
}

export function getDemoLeadById(id: string): Lead | null {
  return buildLeads().find((l) => l.id === id) ?? null;
}

export function getDemoMessages(leadId?: string): Message[] {
  if (leadId) return buildMessagesForLead(leadId);
  const leads = buildLeads();
  const leadIdsWithMessages = leads.slice(0, 14).map((l) => l.id);
  const all: Message[] = [];
  for (const lid of leadIdsWithMessages) {
    all.push(...buildMessagesForLead(lid));
  }
  all.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return all.slice(0, 20);
}

export function getDemoInsights(leadId: string): Insight[] {
  return buildInsightsForLead(leadId);
}

export function getDemoActivity(limit = 25): ActivityItem[] {
  const leads = buildLeads();
  const agents = buildAgents();
  const allMessages = getDemoMessages();
  const leadById = new Map(leads.map((l) => [l.id, l]));
  const agentById = new Map(agents.map((a) => [a.id, a]));

  const activities: ActivityItem[] = [];

  for (const lead of leads) {
    const agentName = lead.assignedToName ?? agentById.get(lead.assignedTo ?? "")?.name;
    activities.push({
      id: `activity-lead-${lead.id}`,
      type: "lead_created",
      title: "Lead added",
      description: lead.source,
      leadId: lead.id,
      leadName: lead.name,
      agentName,
      createdAt: lead.createdAt ?? new Date().toISOString(),
    });
  }

  for (const msg of allMessages) {
    const lead = msg.leadId ? leadById.get(msg.leadId) : undefined;
    const activityType: ActivityItem["type"] = msg.direction === "outbound" ? "message_sent" : "message_received";
    activities.push({
      id: `activity-msg-${msg.id}`,
      type: activityType,
      title: msg.direction === "outbound" ? "Message sent" : "Message received",
      description: lead ? `To ${lead.name}` : msg.body.slice(0, 40) + (msg.body.length > 40 ? "…" : ""),
      leadId: msg.leadId,
      leadName: lead?.name,
      createdAt: msg.createdAt,
    });
  }

  activities.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return activities.slice(0, limit);
}

const thisMonthPrefix = new Date().toISOString().slice(0, 7);

export function computeDashboardStatsFromLeads(
  leads: Lead[],
  role: Role,
  agentId?: string
): DashboardStats {
  const today = new Date().toISOString().slice(0, 10);
  const slice = role === "agent" && agentId ? leads.filter((l) => l.assignedTo === agentId) : leads;
  const leadsToday = slice.filter((l) => l.createdAt?.startsWith(today)).length;
  const qualified = slice.filter((l) => l.status === "qualified" || l.status === "appointment").length;
  const qualifiedRate = slice.length ? Math.round((qualified / slice.length) * 100) : 0;
  const appointments = slice.filter((l) => l.status === "appointment").length;
  const closedThisMonth = slice.filter(
    (l) => l.status === "closed" && (l.createdAt?.startsWith(thisMonthPrefix) ?? false)
  ).length;
  const activeLeads = slice.filter((l) => l.status !== "closed" && l.status !== "lost").length;
  const avgResponseTime = role === "agent" && agentId ? "12 min" : "8 min";
  return {
    leadsToday,
    qualifiedRate,
    avgResponseTime,
    appointments,
    closedThisMonth,
    activeLeads,
  };
}

export function getDashboardStats(role: Role, agentId?: string): DashboardStats {
  return computeDashboardStatsFromLeads(buildLeads(), role, agentId);
}

export function getDemoDashboardStats(): DashboardStats {
  return getDashboardStats("owner");
}

export function getDemoAnalytics(): {
  totalLeads: number;
  avgResponseMin: number;
  conversionRate: number;
  responseRate: number;
} {
  const leads = buildLeads();
  const qualified = leads.filter(
    (l) => l.status === "qualified" || l.status === "appointment" || l.status === "closed"
  ).length;
  return {
    totalLeads: leads.length,
    avgResponseMin: 3,
    conversionRate: leads.length ? Math.round((qualified / leads.length) * 100) : 0,
    responseRate: 95,
  };
}

export function getDemoLeadsByDay(): { date: string; label: string; leads: number }[] {
  const leads = buildLeads();
  const days: { date: string; label: string; leads: number }[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const dateStr = d.toISOString().slice(0, 10);
    const label = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getDay()];
    const count = leads.filter((l) => l.createdAt?.startsWith(dateStr)).length;
    days.push({ date: dateStr, label, leads: count });
  }
  return days;
}

export function appendMessage(leadId: string, body: string, direction: "inbound" | "outbound" = "outbound"): Message {
  const msgs = messagesCache.get(leadId) ?? buildMessagesForLead(leadId);
  const msg: Message = {
    id: `msg-${leadId}-${Date.now()}`,
    direction,
    body,
    createdAt: new Date().toISOString(),
    leadId,
    read: direction === "outbound",
  };
  msgs.push(msg);
  messagesCache.set(leadId, msgs);
  return msg;
}

export function addLead(lead: Omit<Lead, "id" | "createdAt" | "updatedAt">): Lead {
  const leads = buildLeads();
  const id = `lead-${Date.now()}`;
  const newLead: Lead = {
    ...lead,
    id,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  leads.push(newLead);
  leadsCache = leads;
  return newLead;
}
