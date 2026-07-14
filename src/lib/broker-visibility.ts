import { sql, type SQL } from "drizzle-orm";
import { leads } from "@/lib/db/schema";

const INTERNAL_SOURCE_CODES = [
  "test",
  "qa-test",
  "qa_calendar_verification",
  "calendar_verification_test",
  "trust_center_simulator",
  "webhook_test",
  "settings_page",
  "demo_seed",
];

const INTERNAL_SOURCE_SQL = sql.raw(INTERNAL_SOURCE_CODES.map((s) => `'${s}'`).join(", "));
const INTERNAL_NAME_PATTERN = "(^|[^a-z0-9])(test|sample|codex|launchqa|verification)([^a-z0-9]|$)";
const INTERNAL_DETAIL_PATTERN = "(synthetic|test lead|verification|simulator|webhook test)";
const INTERNAL_AGENT_PATTERN = /(^|[^a-z0-9])(test|demo|sample|qa|codex)([^a-z0-9]|$)/i;

export function brokerVisibleLeadFilter(): SQL {
  return sql`(
    ${leads.isTest} = false
    and coalesce(${leads.metadata}->>'isDemo', 'false') <> 'true'
    and coalesce(${leads.metadata}->>'testLead', 'false') <> 'true'
    and lower(coalesce(${leads.source}, '')) not in (${INTERNAL_SOURCE_SQL})
    and coalesce(${leads.name}, '') !~* ${INTERNAL_NAME_PATTERN}
    and coalesce(${leads.sourceDetail}, '') !~* ${INTERNAL_DETAIL_PATTERN}
  )`;
}

export function brokerVisibleLeadAliasFilter(alias: string): SQL {
  if (!/^[a-z_][a-z0-9_]*$/i.test(alias)) {
    throw new Error(`Unsafe SQL alias: ${alias}`);
  }
  const a = sql.raw(alias);
  return sql`(
    ${a}.is_test = false
    and coalesce(${a}.metadata->>'isDemo', 'false') <> 'true'
    and coalesce(${a}.metadata->>'testLead', 'false') <> 'true'
    and lower(coalesce(${a}.source, '')) not in (${INTERNAL_SOURCE_SQL})
    and coalesce(${a}.name, '') !~* ${INTERNAL_NAME_PATTERN}
    and coalesce(${a}.source_detail, '') !~* ${INTERNAL_DETAIL_PATTERN}
  )`;
}

export function isBrokerVisibleAgent(agent: {
  role?: string | null;
  platformRole?: string | null;
  name?: string | null;
  email?: string | null;
}): boolean {
  if (agent.role === "owner" || agent.platformRole === "super_admin") return false;
  const haystack = `${agent.name ?? ""} ${agent.email ?? ""}`.trim();
  return !INTERNAL_AGENT_PATTERN.test(haystack);
}

export function toBrokerAgent(agent: {
  id: string;
  name?: string | null;
  email: string;
  phone?: string | null;
  role?: string | null;
  isActive?: boolean | null;
  routingWeight?: number | null;
  capacityPerDay?: number | null;
  createdAt?: Date | string | null;
}) {
  return {
    id: agent.id,
    name: agent.name ?? agent.email,
    email: agent.email,
    phone: agent.phone ?? "",
    role: agent.role ?? "agent",
    active: !!agent.isActive,
    isActive: !!agent.isActive,
    routingWeight: agent.routingWeight ?? 5,
    roundRobinWeight: agent.routingWeight ?? 5,
    capacityPerDay: agent.capacityPerDay ?? 8,
    createdAt: agent.createdAt instanceof Date ? agent.createdAt.toISOString() : agent.createdAt ?? undefined,
  };
}
