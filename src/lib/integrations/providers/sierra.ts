import type {
  CrmProvider,
  CrmAgent,
  CrmLead,
  CrmTag,
  CrmNotePayload,
  CrmStatusPayload,
  CrmSyncResult,
} from "../crm-provider";

const BASE_URL = "https://api.sierrainteractive.com/v2";

async function sierraFetch(
  apiKey: string,
  path: string,
  opts?: { method?: string; body?: unknown }
): Promise<Response> {
  return fetch(`${BASE_URL}${path}`, {
    method: opts?.method ?? "GET",
    headers: {
      "Sierra-ApiKey": apiKey,
      "Content-Type": "application/json",
    },
    ...(opts?.body ? { body: JSON.stringify(opts.body) } : {}),
  });
}

export const sierraProvider: CrmProvider = {
  name: "sierra",

  async validateCredentials(apiKey: string): Promise<CrmSyncResult<{ agentCount: number }>> {
    try {
      const res = await sierraFetch(apiKey, "/users");
      if (!res.ok) {
        return { success: false, error: `Invalid API key (${res.status})` };
      }
      const data = await res.json();
      const usersList = Array.isArray(data.data) ? data.data : Array.isArray(data) ? data : [];
      return { success: true, data: { agentCount: usersList.length } };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : "Connection failed" };
    }
  },

  async fetchAgents(apiKey: string): Promise<CrmSyncResult<CrmAgent[]>> {
    try {
      const res = await sierraFetch(apiKey, "/users");
      if (!res.ok) {
        return { success: false, error: `Failed to fetch agents (${res.status})` };
      }
      const data = await res.json();
      const rawUsers = Array.isArray(data.data) ? data.data : Array.isArray(data) ? data : [];

      const agents: CrmAgent[] = rawUsers.map((u: Record<string, unknown>) => ({
        externalId: String(u.id ?? ""),
        email: (typeof u.email === "string" ? u.email : "").toLowerCase().trim(),
        name: [u.firstName, u.lastName].filter(Boolean).join(" ").trim() || (typeof u.name === "string" ? u.name : "") || undefined,
        phone: typeof u.phone === "string" ? u.phone : undefined,
        isActive: u.isActive !== false && u.status !== "inactive",
      }));

      return { success: true, data: agents.filter((a) => a.email) };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : "Failed to fetch agents" };
    }
  },

  async fetchLeads(
    apiKey: string,
    opts?: { limit?: number; offset?: number; since?: string }
  ): Promise<CrmSyncResult<{ leads: CrmLead[]; total: number }>> {
    try {
      const limit = opts?.limit ?? 50;
      const offset = opts?.offset ?? 0;
      let path = `/leads?limit=${limit}&startPosition=${offset}`;
      if (opts?.since) {
        path += `&updatedAfter=${encodeURIComponent(opts.since)}`;
      }

      const res = await sierraFetch(apiKey, path);
      if (!res.ok) {
        return { success: false, error: `Failed to fetch leads (${res.status})` };
      }
      const data = await res.json();
      const rawLeads = Array.isArray(data.data) ? data.data : [];
      const total = typeof data.totalResults === "number" ? data.totalResults : rawLeads.length;

      const crmLeads: CrmLead[] = rawLeads.map((p: Record<string, unknown>) => {
        const emails = Array.isArray(p.emails) ? (p.emails as string[]) : [];
        const phones = Array.isArray(p.phoneNumbers) ? (p.phoneNumbers as string[]) : [];

        return {
          externalId: String(p.id ?? ""),
          firstName: typeof p.firstName === "string" ? p.firstName : undefined,
          lastName: typeof p.lastName === "string" ? p.lastName : undefined,
          name: [p.firstName, p.lastName].filter(Boolean).join(" ").trim() || undefined,
          email: typeof p.email === "string" ? p.email : emails[0],
          phone: typeof p.phone === "string" ? p.phone : phones[0],
          source: typeof p.source === "string" ? p.source : typeof p.leadSource === "string" ? p.leadSource : undefined,
          status: typeof p.status === "string" ? p.status : undefined,
          tags: Array.isArray(p.tags) ? (p.tags as string[]) : [],
          propertyAddress: typeof p.streetAddress === "string" ? p.streetAddress : undefined,
          budget: typeof p.priceRange === "string" ? p.priceRange : undefined,
          createdAt: typeof p.createdDate === "string" ? p.createdDate : undefined,
          updatedAt: typeof p.modifiedDate === "string" ? p.modifiedDate : undefined,
        };
      });

      return { success: true, data: { leads: crmLeads, total } };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : "Failed to fetch leads" };
    }
  },

  async fetchTags(apiKey: string): Promise<CrmSyncResult<CrmTag[]>> {
    try {
      const res = await sierraFetch(apiKey, "/tags");
      if (!res.ok) {
        if (res.status === 404) {
          return { success: true, data: [] };
        }
        return { success: false, error: `Failed to fetch tags (${res.status})` };
      }
      const data = await res.json();
      const rawTags = Array.isArray(data.data) ? data.data : Array.isArray(data) ? data : [];

      return {
        success: true,
        data: rawTags.map((t: Record<string, unknown>) => ({
          externalId: String(t.id ?? t.name ?? ""),
          name: typeof t.name === "string" ? t.name : String(t.id ?? ""),
        })),
      };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : "Failed to fetch tags" };
    }
  },

  async pushNote(apiKey: string, payload: CrmNotePayload): Promise<CrmSyncResult<void>> {
    try {
      const res = await sierraFetch(apiKey, `/leads/${payload.externalLeadId}/notes`, {
        method: "POST",
        body: { note: payload.note, subject: "LeadHandler Note" },
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        return { success: false, error: `Failed to push note (${res.status}): ${errText.slice(0, 200)}` };
      }
      return { success: true };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : "Failed to push note" };
    }
  },

  async pushStatus(apiKey: string, payload: CrmStatusPayload): Promise<CrmSyncResult<void>> {
    try {
      const stageMap: Record<string, string> = {
        new: "New",
        contacted: "Attempted Contact",
        qualified: "Qualified",
        assigned: "Active",
        converted: "Closed",
        dead: "Dead",
        closed: "Closed",
        lost: "Dead",
        appointment: "Appointment Set",
      };

      const status = stageMap[payload.status] ?? "Active";

      const res = await sierraFetch(apiKey, `/leads/${payload.externalLeadId}`, {
        method: "PUT",
        body: { status },
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        return { success: false, error: `Failed to push status (${res.status}): ${errText.slice(0, 200)}` };
      }
      return { success: true };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : "Failed to push status" };
    }
  },

  async pushLead(apiKey: string, lead): Promise<CrmSyncResult<{ externalId: string }>> {
    try {
      const body: Record<string, unknown> = {};
      if (lead.firstName) body.firstName = lead.firstName;
      if (lead.lastName) body.lastName = lead.lastName;
      if (lead.phone) body.phone = lead.phone;
      if (lead.email) body.email = lead.email;
      if (lead.source) body.leadSource = lead.source;
      if (lead.tags?.length) body.tags = lead.tags;
      if (lead.notes) body.note = lead.notes;

      const res = await sierraFetch(apiKey, "/leads", {
        method: "POST",
        body,
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        return { success: false, error: `Failed to push lead (${res.status}): ${errText.slice(0, 200)}` };
      }

      const data = await res.json();
      return { success: true, data: { externalId: String(data.data?.id ?? data.id ?? data.leadId ?? "") } };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : "Failed to push lead" };
    }
  },
};
