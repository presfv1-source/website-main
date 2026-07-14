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
import { describeFubHttpFailure, redactFubError } from "../fub-errors";
import { extractFubAssignedAgentExternalId } from "../fub-mapping";

function authHeader(apiKey: string): string {
  if (/^Bearer\s+/i.test(apiKey)) return apiKey;
  return "Basic " + Buffer.from(`${apiKey}:`).toString("base64");
}

export async function registerFollowUpBossWebhook(
  _apiKey: string,
  brokerageId: string,
  appUrl: string
): Promise<{ webhookId: string | null; error?: string }> {
  // Legacy entrypoint retained for scripts. The shared registrar owns secret
  // generation, secret-bearing callback URLs, both event types, and dedupe.
  const { registerFubWebhooks } = await import("../fub-webhooks");
  const result = await registerFubWebhooks(brokerageId, appUrl);
  const firstError = result.registered.find((row) => row.error)?.error;
  return { webhookId: result.primaryWebhookId, error: firstError };
}

function retryDelayMs(response: Response, attempt: number): number {
  const retryAfter = response.headers.get("retry-after");
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds)) return Math.min(Math.max(seconds * 1000, 0), 2_000);
  }
  return Math.min(250 * 2 ** attempt, 2_000);
}

function shouldRetry(method: string, status: number, attempt: number): boolean {
  if (attempt >= 2) return false;
  if (status === 429) return true;
  return (method === "GET" || method === "PUT") && status >= 500;
}

export async function fubFetch(
  apiKey: string,
  path: string,
  opts?: { method?: string; body?: unknown }
): Promise<Response> {
  const method = opts?.method ?? "GET";
  let response: Response | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    response = await fetch(`https://api.followupboss.com/v1${path}`, {
      method,
      headers: {
        Authorization: authHeader(apiKey),
        "Content-Type": "application/json",
        "X-System": process.env.FUB_SYSTEM_NAME || "LeadHandler",
        ...(process.env.FUB_SYSTEM_KEY ? { "X-System-Key": process.env.FUB_SYSTEM_KEY } : {}),
      },
      ...(opts?.body ? { body: JSON.stringify(opts.body) } : {}),
    });
    if (!shouldRetry(method, response.status, attempt)) return response;
    await new Promise((resolve) => setTimeout(resolve, retryDelayMs(response!, attempt)));
  }
  return response!;
}

/**
 * Fetch a page of FUB /people with a tolerant fallback path.
 *
 * Some FUB accounts reject the strict query (sort + fields filter) with HTTP
 * 400 — usually because one of the requested `fields` isn't enabled for that
 * account or the `sort` key isn't accepted. When that happens we retry with a
 * minimal query (`limit` + `offset` only, plus `updatedAfter` if provided)
 * and return whatever shape FUB gives us. Compliance/auth errors (401/403)
 * are NOT retried.
 */
async function fetchFubPeoplePage(
  apiKey: string,
  opts: { limit: number; offset: number; since?: string; cursor?: string }
): Promise<CrmSyncResult<Record<string, unknown>>> {
  const { limit, offset, since, cursor } = opts;
  if (cursor) {
    const cursorPath = normalizeFubPeopleCursor(cursor);
    if (!cursorPath) {
      return { success: false, error: "Follow Up Boss returned an invalid pagination cursor" };
    }
    const cursorRes = await fubFetch(apiKey, cursorPath);
    if (!cursorRes.ok) {
      return {
        success: false,
        error: describeFubHttpFailure("Lead fetch", cursorRes.status, cursorRes.headers.get("retry-after")),
      };
    }
    const data = await cursorRes.json().catch(() => ({}));
    return { success: true, data: data as Record<string, unknown> };
  }
  const sinceQs = since ? `&updatedAfter=${encodeURIComponent(since)}` : "";
  const strictPath = `/people?limit=${limit}&offset=${offset}&sort=created&fields=id,firstName,lastName,emails,phones,source,stage,tags,created,updated,streetAddress,price,assignedTo${sinceQs}`;
  const fallbackPath = `/people?limit=${limit}&offset=${offset}${sinceQs}`;

  const strictRes = await fubFetch(apiKey, strictPath);
  if (strictRes.ok) {
    const data = await strictRes.json().catch(() => ({}));
    return { success: true, data: data as Record<string, unknown> };
  }

  if (strictRes.status !== 400) {
    return {
      success: false,
      error: describeFubHttpFailure("Lead fetch", strictRes.status, strictRes.headers.get("retry-after")),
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

  return {
    success: false,
    error: describeFubHttpFailure("Lead fetch", fallbackRes.status, fallbackRes.headers.get("retry-after")),
  };
}

/**
 * Accept only FUB-issued /people continuations. The opaque path retains every
 * provider query parameter (including future cursor tokens) while preventing
 * a response from turning the authenticated client into an open redirect.
 */
export function normalizeFubPeopleCursor(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value, "https://api.followupboss.com");
    if (url.origin !== "https://api.followupboss.com") return null;
    const path = url.pathname.replace(/^\/v1(?=\/)/, "");
    if (path !== "/people") return null;
    return `${path}${url.search}`;
  } catch {
    return null;
  }
}

function fubNextPeopleCursor(data: Record<string, unknown>): string | null {
  const metadata = data._metadata && typeof data._metadata === "object"
    ? data._metadata as Record<string, unknown>
    : {};
  const raw = metadata.nextLink ?? metadata.next ?? metadata.nextCursor ?? data.nextLink ?? data.next;
  return normalizeFubPeopleCursor(raw);
}

async function fetchAllFubUsers(apiKey: string): Promise<CrmSyncResult<Record<string, unknown>[]>> {
  const users: Record<string, unknown>[] = [];
  const limit = 100;
  for (let offset = 0; offset < 2_000; offset += limit) {
    const response = await fubFetch(apiKey, `/users?limit=${limit}&offset=${offset}`);
    if (!response.ok) {
      return {
        success: false,
        error: describeFubHttpFailure("Agent fetch", response.status, response.headers.get("retry-after")),
      };
    }
    const data = await response.json().catch(() => ({}));
    const page = Array.isArray(data.users) ? data.users : Array.isArray(data) ? data : [];
    users.push(...page.filter((user: unknown): user is Record<string, unknown> => !!user && typeof user === "object"));
    const total = typeof data?._metadata?.total === "number" ? data._metadata.total : null;
    if (page.length < limit || (total != null && users.length >= total)) break;
  }
  return { success: true, data: users };
}

export const followUpBossProvider: CrmProvider = {
  name: "followupboss",

  async validateCredentials(apiKey: string): Promise<CrmSyncResult<{ agentCount: number }>> {
    try {
      const result = await fetchAllFubUsers(apiKey);
      if (!result.success || !result.data) return { success: false, error: result.error };
      return { success: true, data: { agentCount: result.data.length } };
    } catch (err) {
      return { success: false, error: redactFubError(err instanceof Error ? err.message : "Connection failed") };
    }
  },

  async fetchAgents(apiKey: string): Promise<CrmSyncResult<CrmAgent[]>> {
    try {
      const result = await fetchAllFubUsers(apiKey);
      if (!result.success || !result.data) return { success: false, error: result.error };
      const rawUsers = result.data;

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
      return { success: false, error: redactFubError(err instanceof Error ? err.message : "Failed to fetch agents") };
    }
  },

  async fetchLeads(
    apiKey: string,
    opts?: { limit?: number; offset?: number; since?: string; cursor?: string }
  ): Promise<CrmSyncResult<{
    leads: CrmLead[];
    total: number;
    nextCursor?: string | null;
    hasMore?: boolean;
  }>> {
    try {
      const limit = opts?.limit ?? 50;
      const offset = opts?.offset ?? 0;
      const fetchPeoplePage = await fetchFubPeoplePage(apiKey, {
        limit,
        offset,
        since: opts?.since,
        cursor: opts?.cursor,
      });
      if (!fetchPeoplePage.success) {
        return { success: false, error: fetchPeoplePage.error };
      }
      const data = (fetchPeoplePage.data ?? {}) as Record<string, unknown>;
      const people = Array.isArray((data as { people?: unknown }).people)
        ? ((data as { people: unknown[] }).people)
        : [];
      const meta = (data as { _metadata?: { total?: unknown } })._metadata;
      const total = typeof meta?.total === "number" ? meta.total : people.length;
      const nextCursor = fubNextPeopleCursor(data);
      // Once FUB hands us an opaque continuation, only its next link can tell
      // us whether another page exists; the original numeric offset is no
      // longer meaningful for later cursor pages.
      const hasMore = !!nextCursor || (!opts?.cursor && total > offset + people.length);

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
          propertyAddress: typeof p.streetAddress === "string" ? p.streetAddress : undefined,
          budget: typeof p.price === "number" ? `$${(p.price as number).toLocaleString()}` : typeof p.price === "string" ? p.price : undefined,
          createdAt: typeof p.created === "string" ? p.created : undefined,
          updatedAt: typeof p.updated === "string" ? p.updated : undefined,
          assignedAgentExternalId: extractFubAssignedAgentExternalId(p),
        });
      }

      return { success: true, data: { leads: crmLeads, total, nextCursor, hasMore } };
    } catch (err) {
      return { success: false, error: redactFubError(err instanceof Error ? err.message : "Failed to fetch leads") };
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
        return { success: false, error: describeFubHttpFailure("Tag fetch", res.status, res.headers.get("retry-after")) };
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
      return { success: false, error: redactFubError(err instanceof Error ? err.message : "Failed to fetch tags") };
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
        return { success: false, error: describeFubHttpFailure("Note write-back", res.status, res.headers.get("retry-after")) };
      }
      return { success: true };
    } catch (err) {
      return { success: false, error: redactFubError(err instanceof Error ? err.message : "Failed to push note") };
    }
  },

  async pushStatus(apiKey: string, payload: CrmStatusPayload): Promise<CrmSyncResult<void>> {
    try {
      const stageMap: Record<string, string> = {
        new: "Lead",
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
        return { success: false, error: describeFubHttpFailure("Status write-back", res.status, res.headers.get("retry-after")) };
      }
      return { success: true };
    } catch (err) {
      return { success: false, error: redactFubError(err instanceof Error ? err.message : "Failed to push status") };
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
        return { success: false, error: describeFubHttpFailure("Appointment write-back", res.status, res.headers.get("retry-after")) };
      }
      return { success: true };
    } catch (err) {
      return { success: false, error: redactFubError(err instanceof Error ? err.message : "Failed to push appointment") };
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
        return { success: false, error: describeFubHttpFailure("Lead write-back", res.status, res.headers.get("retry-after")) };
      }

      const data = await res.json();
      const responsePerson = data.person && typeof data.person === "object" ? data.person as Record<string, unknown> : null;
      const externalId = String(data.personId ?? responsePerson?.id ?? data.id ?? "");
      return { success: true, data: { externalId } };
    } catch (err) {
      return { success: false, error: redactFubError(err instanceof Error ? err.message : "Failed to push lead") };
    }
  },
};
