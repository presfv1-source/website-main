import type {
  CrmProvider,
  CrmAgent,
  CrmLead,
  CrmTag,
  CrmNotePayload,
  CrmStatusPayload,
  CrmAppointmentPayload,
  CrmSyncResult,
} from "../crm-provider";

function authHeader(apiKey: string): string {
  return "Basic " + Buffer.from(`${apiKey}:`).toString("base64");
}

export async function registerFollowUpBossWebhook(
  apiKey: string,
  brokerageId: string,
  appUrl: string
): Promise<{ webhookId: string | null; error?: string }> {
  try {
    const base = appUrl.replace(/\/$/, "");
    const webhookUrl = `${base}/api/integrations/followupboss/webhook?brokerageId=${brokerageId}`;
    // FUB requires `system` (and `X-System` header) to identify the
    // integration on API-key-authenticated requests. OAuth requests get this
    // automatically from the OAuth app, but API-key callers must set it.
    const systemName = process.env.FUB_SYSTEM_NAME || "LeadHandler";
    const systemKey = process.env.FUB_SYSTEM_KEY;
    const headers: Record<string, string> = {
      Authorization: authHeader(apiKey),
      "Content-Type": "application/json",
      "X-System": systemName,
    };
    if (systemKey) headers["X-System-Key"] = systemKey;

    const res = await fetch("https://api.followupboss.com/v1/webhooks", {
      method: "POST",
      headers,
      body: JSON.stringify({
        event: "peopleCreated",
        url: webhookUrl,
        system: systemName,
        ...(systemKey ? { systemKey } : {}),
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      return { webhookId: null, error: `FUB webhook registration failed (${res.status}): ${errText.slice(0, 200)}` };
    }

    const data = await res.json().catch(() => ({}));
    const id = data?.id ?? data?.webhookId;
    return { webhookId: id != null ? String(id) : null };
  } catch (err) {
    return { webhookId: null, error: err instanceof Error ? err.message : "Webhook registration error" };
  }
}

async function fubFetch(
  apiKey: string,
  path: string,
  opts?: { method?: string; body?: unknown }
): Promise<Response> {
  return fetch(`https://api.followupboss.com/v1${path}`, {
    method: opts?.method ?? "GET",
    headers: {
      Authorization: authHeader(apiKey),
      "Content-Type": "application/json",
    },
    ...(opts?.body ? { body: JSON.stringify(opts.body) } : {}),
  });
}

/**
 * Fetch a page of FUB /people with a tolerant fallback path.
 *
 * Some FUB accounts reject the strict query (sort + fields filter) with HTTP
 * 400 — usually because one of the requested `fields` isn't enabled for that
 * account or the `sort` key isn't accepted. When that happens we retry with a
 * minimal query (`limit` + `offset` only, plus `lastModified` if provided)
 * and return whatever shape FUB gives us. Compliance/auth errors (401/403)
 * are NOT retried.
 */
async function fetchFubPeoplePage(
  apiKey: string,
  opts: { limit: number; offset: number; since?: string }
): Promise<CrmSyncResult<Record<string, unknown>>> {
  const { limit, offset, since } = opts;
  const sinceQs = since ? `&lastModified=${encodeURIComponent(since)}` : "";
  const strictPath = `/people?limit=${limit}&offset=${offset}&sort=created&fields=id,firstName,lastName,emails,phones,source,stage,tags,created,updated,streetAddress,price${sinceQs}`;
  const fallbackPath = `/people?limit=${limit}&offset=${offset}${sinceQs}`;

  const strictRes = await fubFetch(apiKey, strictPath);
  if (strictRes.ok) {
    const data = await strictRes.json().catch(() => ({}));
    return { success: true, data: data as Record<string, unknown> };
  }

  if (strictRes.status !== 400) {
    const errText = await strictRes.text().catch(() => "");
    return {
      success: false,
      error: `Failed to fetch leads (${strictRes.status}): ${errText.slice(0, 200)}`,
    };
  }

  // 400 → retry with minimal query.
  const fallbackRes = await fubFetch(apiKey, fallbackPath);
  if (fallbackRes.ok) {
    console.info(
      `[fub] /people strict query returned 400; fallback minimal query succeeded (limit=${limit} offset=${offset})`
    );
    const data = await fallbackRes.json().catch(() => ({}));
    return { success: true, data: data as Record<string, unknown> };
  }

  const errText = await fallbackRes.text().catch(() => "");
  return {
    success: false,
    error: `Failed to fetch leads (${fallbackRes.status}): ${errText.slice(0, 200)}`,
  };
}

export const followUpBossProvider: CrmProvider = {
  name: "followupboss",

  async validateCredentials(apiKey: string): Promise<CrmSyncResult<{ agentCount: number }>> {
    try {
      const res = await fubFetch(apiKey, "/users");
      if (!res.ok) {
        return { success: false, error: `Invalid API key (${res.status})` };
      }
      const data = await res.json();
      const users = Array.isArray(data.users) ? data.users : Array.isArray(data) ? data : [];
      return { success: true, data: { agentCount: users.length } };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : "Connection failed" };
    }
  },

  async fetchAgents(apiKey: string): Promise<CrmSyncResult<CrmAgent[]>> {
    try {
      const res = await fubFetch(apiKey, "/users");
      if (!res.ok) {
        return { success: false, error: `Failed to fetch agents (${res.status})` };
      }
      const data = await res.json();
      const rawUsers = Array.isArray(data.users) ? data.users : Array.isArray(data) ? data : [];

      const agents: CrmAgent[] = rawUsers.map((u: Record<string, unknown>) => {
        const emails = Array.isArray(u.emails)
          ? u.emails.map((e: unknown) => typeof e === "string" ? e : (e as Record<string, unknown>)?.value).filter(Boolean)
          : [];
        const phones = Array.isArray(u.phones)
          ? u.phones.map((p: unknown) => typeof p === "string" ? p : (p as Record<string, unknown>)?.value).filter(Boolean)
          : [];

        const email = (typeof u.email === "string" ? u.email : emails[0] ?? "") as string;
        const phone = (typeof u.phone === "string" ? u.phone : phones[0] ?? "") as string;
        const name = [u.firstName, u.lastName].filter(Boolean).join(" ").trim() || (typeof u.name === "string" ? u.name : "");

        return {
          externalId: String(u.id),
          email: email.toLowerCase().trim(),
          name: name || undefined,
          phone: phone || undefined,
          isActive: u.status !== "inactive" && u.status !== "deleted",
        };
      });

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
      const fetchPeoplePage = await fetchFubPeoplePage(apiKey, { limit, offset, since: opts?.since });
      if (!fetchPeoplePage.success) {
        return { success: false, error: fetchPeoplePage.error };
      }
      const data = (fetchPeoplePage.data ?? {}) as Record<string, unknown>;
      const people = Array.isArray((data as { people?: unknown }).people)
        ? ((data as { people: unknown[] }).people)
        : [];
      const meta = (data as { _metadata?: { total?: unknown } })._metadata;
      const total = typeof meta?.total === "number" ? meta.total : people.length;

      const crmLeads: CrmLead[] = [];

      for (const rawPerson of people) {
        const p = rawPerson as Record<string, unknown>;
        const emails = Array.isArray(p.emails)
          ? p.emails.map((e: unknown) => typeof e === "string" ? e : (e as Record<string, unknown>)?.value).filter(Boolean) as string[]
          : [];
        const phones = Array.isArray(p.phones)
          ? p.phones.map((ph: unknown) => typeof ph === "string" ? ph : (ph as Record<string, unknown>)?.value).filter(Boolean) as string[]
          : [];
        const tags = Array.isArray(p.tags)
          ? p.tags.map((t: unknown) => typeof t === "string" ? t : (t as Record<string, unknown>)?.name).filter(Boolean) as string[]
          : [];

        let notes: string | undefined;
        try {
          const notesRes = await fubFetch(apiKey, `/notes?personId=${p.id}&limit=5&sort=-created`);
          if (notesRes.ok) {
            const notesData = await notesRes.json();
            const notesList = Array.isArray(notesData.notes) ? notesData.notes : [];
            if (notesList.length > 0) {
              notes = notesList
                .map((n: Record<string, unknown>) => typeof n.body === "string" ? n.body : "")
                .filter(Boolean)
                .join("\n---\n");
            }
          }
        } catch {}

        crmLeads.push({
          externalId: String(p.id),
          firstName: typeof p.firstName === "string" ? p.firstName : undefined,
          lastName: typeof p.lastName === "string" ? p.lastName : undefined,
          name: [p.firstName, p.lastName].filter(Boolean).join(" ").trim() || undefined,
          email: emails[0],
          phone: phones[0],
          source: typeof p.source === "string" ? p.source : undefined,
          status: typeof p.stage === "string" ? p.stage : undefined,
          tags,
          notes,
          propertyAddress: typeof p.streetAddress === "string" ? p.streetAddress : undefined,
          budget: typeof p.price === "number" ? `$${(p.price as number).toLocaleString()}` : typeof p.price === "string" ? p.price : undefined,
          createdAt: typeof p.created === "string" ? p.created : undefined,
          updatedAt: typeof p.updated === "string" ? p.updated : undefined,
        });
      }

      return { success: true, data: { leads: crmLeads, total } };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : "Failed to fetch leads" };
    }
  },

  async fetchTags(apiKey: string): Promise<CrmSyncResult<CrmTag[]>> {
    try {
      const res = await fubFetch(apiKey, "/tags");
      if (!res.ok) {
        if (res.status === 404) {
          const leadsResult = await this.fetchLeads(apiKey, { limit: 100 });
          if (leadsResult.success && leadsResult.data) {
            const tagSet = new Set<string>();
            for (const lead of leadsResult.data.leads) {
              if (lead.tags) {
                for (const t of lead.tags) tagSet.add(t);
              }
            }
            return {
              success: true,
              data: Array.from(tagSet).map((name) => ({ externalId: name.toLowerCase().replace(/\s+/g, "_"), name })),
            };
          }
          return { success: true, data: [] };
        }
        return { success: false, error: `Failed to fetch tags (${res.status})` };
      }
      const data = await res.json();
      const rawTags = Array.isArray(data.tags) ? data.tags : Array.isArray(data) ? data : [];

      return {
        success: true,
        data: rawTags.map((t: unknown) => {
          if (typeof t === "string") return { externalId: t.toLowerCase().replace(/\s+/g, "_"), name: t };
          const tag = t as Record<string, unknown>;
          const name = (typeof tag.name === "string" ? tag.name : typeof tag.tag === "string" ? tag.tag : String(tag.id ?? "")) ;
          return { externalId: String(tag.id ?? name.toLowerCase().replace(/\s+/g, "_")), name };
        }),
      };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : "Failed to fetch tags" };
    }
  },

  async pushNote(apiKey: string, payload: CrmNotePayload): Promise<CrmSyncResult<void>> {
    try {
      const res = await fubFetch(apiKey, "/notes", {
        method: "POST",
        body: {
          personId: parseInt(payload.externalLeadId, 10),
          body: payload.note,
          subject: "LeadHandler Note",
        },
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
        assigned: "Prospect",
        converted: "Active Client",
        dead: "Trash",
        closed: "Past Client",
        lost: "Trash",
        appointment: "Active Client",
      };

      const stage = stageMap[payload.status] ?? "Prospect";

      const res = await fubFetch(apiKey, `/people/${payload.externalLeadId}`, {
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

  async pushAppointment(apiKey: string, payload: CrmAppointmentPayload): Promise<CrmSyncResult<void>> {
    try {
      const res = await fubFetch(apiKey, "/appointments", {
        method: "POST",
        body: {
          personId: parseInt(payload.externalLeadId, 10),
          start: payload.startIso,
          end: payload.endIso,
          description: payload.description,
        },
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        return { success: false, error: `Failed to push appointment (${res.status}): ${errText.slice(0, 200)}` };
      }
      return { success: true };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : "Failed to push appointment" };
    }
  },

  async pushLead(apiKey: string, lead): Promise<CrmSyncResult<{ externalId: string }>> {
    try {
      const person: Record<string, unknown> = {
        tags: lead.tags ?? ["LeadHandler"],
      };
      if (lead.firstName) person.firstName = lead.firstName;
      if (lead.lastName) person.lastName = lead.lastName;
      if (lead.phone) person.phones = [{ value: lead.phone }];
      if (lead.email) person.emails = [{ value: lead.email }];
      if (lead.source) person.source = lead.source;

      const eventPayload: Record<string, unknown> = {
        source: "LeadHandler",
        type: "Registration",
        person,
      };

      if (lead.notes) eventPayload.description = lead.notes;
      if (lead.propertyAddress) eventPayload.property = { street: lead.propertyAddress };

      const res = await fubFetch(apiKey, "/events", {
        method: "POST",
        body: eventPayload,
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        return { success: false, error: `Failed to push lead (${res.status}): ${errText.slice(0, 200)}` };
      }

      const data = await res.json();
      const responsePerson = data.person && typeof data.person === "object" ? data.person as Record<string, unknown> : null;
      const externalId = String(data.personId ?? responsePerson?.id ?? data.id ?? "");
      return { success: true, data: { externalId } };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : "Failed to push lead" };
    }
  },
};
