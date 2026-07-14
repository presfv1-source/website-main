import type {
  CrmProvider,
  CrmAgent,
  CrmLead,
  CrmTag,
  CrmNotePayload,
  CrmStatusPayload,
  CrmSyncResult,
} from "../crm-provider";

const BASE_URL = "https://api-v2.liondesk.com";

async function ldFetch(
  apiKey: string,
  path: string,
  opts?: { method?: string; body?: unknown }
): Promise<Response> {
  return fetch(`${BASE_URL}${path}`, {
    method: opts?.method ?? "GET",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    ...(opts?.body ? { body: JSON.stringify(opts.body) } : {}),
  });
}

export const liondeskProvider: CrmProvider = {
  name: "liondesk",

  async validateCredentials(apiKey: string): Promise<CrmSyncResult<{ agentCount: number }>> {
    try {
      const res = await ldFetch(apiKey, "/contacts?limit=1");
      if (!res.ok) {
        return { success: false, error: `Invalid API key (${res.status})` };
      }
      return { success: true, data: { agentCount: 1 } };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : "Connection failed" };
    }
  },

  async fetchAgents(_apiKey: string): Promise<CrmSyncResult<CrmAgent[]>> {
    return { success: true, data: [], error: "LionDesk does not expose a team users API — agents must be added manually in LeadHandler." };
  },

  async fetchLeads(
    apiKey: string,
    opts?: { limit?: number; offset?: number; since?: string }
  ): Promise<CrmSyncResult<{ leads: CrmLead[]; total: number }>> {
    try {
      const limit = opts?.limit ?? 50;
      const page = opts?.offset ? Math.floor(opts.offset / limit) + 1 : 1;
      let path = `/contacts?limit=${limit}&page=${page}`;
      if (opts?.since) {
        path += `&updated_at_from=${encodeURIComponent(opts.since)}`;
      }

      const res = await ldFetch(apiKey, path);
      if (!res.ok) {
        return { success: false, error: `Failed to fetch leads (${res.status})` };
      }
      const data = await res.json();
      const rawLeads = Array.isArray(data.data) ? data.data : [];
      const total = typeof data.meta?.total === "number" ? data.meta.total : rawLeads.length;

      const crmLeads: CrmLead[] = rawLeads.map((p: Record<string, unknown>) => ({
        externalId: String(p.id ?? ""),
        firstName: typeof p.first_name === "string" ? p.first_name : undefined,
        lastName: typeof p.last_name === "string" ? p.last_name : undefined,
        name: [p.first_name, p.last_name].filter(Boolean).join(" ").trim() || undefined,
        email: typeof p.email === "string" ? p.email : undefined,
        phone: typeof p.phone === "string" ? p.phone : typeof p.mobile_phone === "string" ? p.mobile_phone : undefined,
        source: typeof p.source === "string" ? p.source : undefined,
        status: typeof p.status === "string" ? p.status : typeof p.stage === "string" ? p.stage : undefined,
        tags: Array.isArray(p.tags) ? (p.tags as string[]) : typeof p.tags === "string" ? p.tags.split(",").map((t: string) => t.trim()) : [],
        notes: typeof p.notes === "string" ? p.notes : undefined,
        propertyAddress: typeof p.address === "string" ? p.address : undefined,
        budget: typeof p.price_range === "string" ? p.price_range : undefined,
        createdAt: typeof p.created_at === "string" ? p.created_at : undefined,
        updatedAt: typeof p.updated_at === "string" ? p.updated_at : undefined,
      }));

      return { success: true, data: { leads: crmLeads, total } };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : "Failed to fetch leads" };
    }
  },

  async fetchTags(apiKey: string): Promise<CrmSyncResult<CrmTag[]>> {
    try {
      const res = await ldFetch(apiKey, "/tags");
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
      const res = await ldFetch(apiKey, `/contacts/${payload.externalLeadId}/notes`, {
        method: "POST",
        body: { note: payload.note },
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
        new: "New Lead",
        contacted: "Contacted",
        qualified: "Qualified",
        assigned: "Active",
        converted: "Closed - Won",
        dead: "Dead",
        closed: "Closed - Won",
        lost: "Closed - Lost",
        appointment: "Appointment Set",
      };

      const stage = stageMap[payload.status] ?? "Active";

      const res = await ldFetch(apiKey, `/contacts/${payload.externalLeadId}`, {
        method: "PUT",
        body: { stage },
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
      const body: Record<string, unknown> = {
        source: lead.source ?? "LeadHandler",
      };
      if (lead.firstName) body.first_name = lead.firstName;
      if (lead.lastName) body.last_name = lead.lastName;
      if (lead.phone) body.phone = lead.phone;
      if (lead.email) body.email = lead.email;
      if (lead.tags?.length) body.tags = lead.tags.join(",");
      if (lead.notes) body.notes = lead.notes;
      if (lead.propertyAddress) body.address = lead.propertyAddress;

      const res = await ldFetch(apiKey, "/contacts", {
        method: "POST",
        body,
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        return { success: false, error: `Failed to push lead (${res.status}): ${errText.slice(0, 200)}` };
      }

      const data = await res.json();
      return { success: true, data: { externalId: String(data.data?.id ?? data.id ?? "") } };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : "Failed to push lead" };
    }
  },
};
