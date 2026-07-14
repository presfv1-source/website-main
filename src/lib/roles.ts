import type { Role } from "./types";

export const ROLES = ["agent", "broker", "owner"] as const;

export const ROLE_LABELS: Record<Role, string> = {
  agent: "Agent",
  broker: "Broker",
  broker_essential: "Broker",
  broker_pro: "Broker",
  owner: "Owner",
};

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  agent: "Can view assigned leads, messages, and their own profile",
  broker: "Full broker access: routing, analytics, dashboard, team management",
  broker_essential: "Full broker access (legacy)",
  broker_pro: "Full broker access (legacy)",
  owner: "Full access: billing, settings, all agents, all data",
};

export const ROLE_HIERARCHY: Record<Role, number> = {
  agent: 0,
  broker_essential: 1,
  broker: 1,
  broker_pro: 1,
  owner: 2,
};

export function hasAtLeastRole(userRole: Role, requiredRole: Role): boolean {
  return ROLE_HIERARCHY[userRole] >= ROLE_HIERARCHY[requiredRole];
}

export function isAgent(role: Role): boolean {
  return role === "agent";
}

export function isBrokerOrAbove(role: Role): boolean {
  return hasAtLeastRole(role, "broker");
}

export function isBrokerPro(role: Role): boolean {
  return hasAtLeastRole(role, "broker");
}

export function isOwner(role: Role): boolean {
  return role === "owner";
}

export function normalizeRole(raw: unknown): Role {
  if (raw === "owner") return "owner";
  if (raw === "broker_pro") return "broker";
  if (raw === "broker_essential") return "broker";
  if (raw === "broker" || raw === "broker-owner") return "broker";
  if (raw === "agent") return "agent";
  if (typeof raw === "string" && raw !== "") {
    console.warn(`[roles] Unknown role "${raw}", defaulting to agent`);
  }
  return "agent";
}

export const PLAN_TO_ROLE: Record<string, Role> = {
  pro: "broker",
  essentials: "broker",
  essential: "broker",
  starter: "broker",
  growth: "broker",
  enterprise: "owner",
};
