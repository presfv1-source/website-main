import type {
  CrmProvider,
  CrmAgent,
  CrmLead,
  CrmTag,
  CrmNotePayload,
  CrmStatusPayload,
  CrmSyncResult,
} from "../crm-provider";

const BASE_URL = "https://api.kvcore.com/v2";

async function kvcFetch(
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

export const kvcoreProvider: CrmProvider = {
  name: "kvcore",

  async validateCredentials(apiKey: string): Promise<CrmSyncResult<{ agentCount: number }>> {
    try {
      const res = await kvcFetch(apiKey, "/users");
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
      const res = await kvcFetch(apiKey, "/users");
      if (!res.ok) {
        return { success: false, error: `Failed to fetch agents (${res.status})` };
      }
      const data = await res.json();
      const rawUsers = Array.isArray(data.data) ? data.data : Array.isArray(data) ? data : [];

      const agents: CrmAgent[] = rawUsers.map((u: Record<string, unknown>) => ({
        externalId: String(u.id ?? ""),
        email: (typeof u.email === "string" ? u.email : "").toLowerCase().trim(),
        name: [u.first_name, u.last_name].filter(Boolean).join(" ").trim() || undefined,
        phone: typeof u.phone === "string" ? u.phone : undefined,
        isActive: u.status !== "inactive" && u.status !== "deleted",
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
      let path = `/leads?limit=${limit}&offset=${offset}`;
      if (opts?.since) {
        path += `&updated_after=${encodeURIComponent(opts.since)}`;
      }

      const res = await kvcFetch(apiKey, path);
      if (!res.ok) {
        return { success: false, error: `Failed to fetch leads (${res.status})` };
      }
      const data = await res.json();
      const rawLeads = Array.isArray(data.data) ? data.data : [];
      const total = typeof data.total === "number" ? data.total : rawLeads.length;

      const crmLeads: CrmLead[] = rawLeads.map((p: Record<string, unknown>) => ({
        externalId: String(p.id ?? ""),
        firstName: typeof p.first_name === "string" ? p.first_name : undefined,
        lastName: typeof p.last_name === "string" ? p.last_name : undefined,
        name: [p.first_name, p.last_name].filter(Boolean).join(" ").trim() || undefined,
        email: typeof p.email === "string" ? p.email : undefined,
        phone: typeof p.phone === "string" ? p.phone : undefined,
        source: typeof p.source === "string" ? p.source : undefined,
        status: typeof p.status === "string" ? p.status : undefined,
        tags: Array.isArray(p.tags) ? (p.tags as string[]) : [],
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
      const res = await kvcFetch(apiKey, "/tags");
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
      const res = await kvcFetch(apiKey, `/leads/${payload.externalLeadId}/notes`, {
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
        new: "New",
        contacted: "Contacted",
        qualified: "Qualified",
        assigned: "Active",
        converted: "Closed Won",
        dead: "Dead",
        closed: "Closed Won",
        lost: "Dead",
        appointment: "Active",
      };

      const status = stageMap[payload.status] ?? "Active";

      const res = await kvcFetch(apiKey, `/leads/${payload.externalLeadId}`, {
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
      if (lead.firstName) body.first_name = lead.firstName;
      if (lead.lastName) body.last_name = lead.lastName;
      if (lead.phone) body.phone = lead.phone;
      if (lead.email) body.email = lead.email;
      if (lead.source) body.source = lead.source;
      if (lead.tags?.length) body.tags = lead.tags;
      if (lead.notes) body.notes = lead.notes;
      if (lead.propertyAddress) body.address = lead.propertyAddress;

      const res = await kvcFetch(apiKey, "/leads", {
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
