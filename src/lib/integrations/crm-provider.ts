export interface CrmAgent {
  externalId: string;
  email: string;
  name?: string;
  phone?: string;
  isActive: boolean;
}

export interface CrmLead {
  externalId: string;
  firstName?: string;
  lastName?: string;
  name?: string;
  email?: string;
  phone?: string;
  source?: string;
  status?: string;
  tags?: string[];
  notes?: string;
  propertyAddress?: string;
  budget?: string;
  createdAt?: string;
  updatedAt?: string;
  assignedAgentExternalId?: string;
}

export interface CrmTag {
  externalId: string;
  name: string;
}

export interface CrmNotePayload {
  externalLeadId: string;
  note: string;
}

export interface CrmStatusPayload {
  externalLeadId: string;
  status: string;
}

export interface CrmAppointmentPayload {
  externalLeadId: string;
  startIso: string;
  endIso: string;
  description: string;
}

export interface CrmSyncResult<T> {
  success: boolean;
  data?: T;
  error?: string;
}

export interface CrmProvider {
  readonly name: string;

  validateCredentials(apiKey: string): Promise<CrmSyncResult<{ agentCount: number }>>;

  fetchAgents(apiKey: string): Promise<CrmSyncResult<CrmAgent[]>>;

  fetchLeads(
    apiKey: string,
    opts?: { limit?: number; offset?: number; since?: string; cursor?: string },
  ): Promise<CrmSyncResult<{
    leads: CrmLead[];
    total: number;
    /** Opaque provider-issued continuation. Callers must not synthesize it. */
    nextCursor?: string | null;
    /** True only when the provider says more rows remain after this page. */
    hasMore?: boolean;
  }>>;

  fetchTags(apiKey: string): Promise<CrmSyncResult<CrmTag[]>>;

  pushNote(apiKey: string, payload: CrmNotePayload): Promise<CrmSyncResult<void>>;

  pushStatus(apiKey: string, payload: CrmStatusPayload): Promise<CrmSyncResult<void>>;

  pushAppointment?(apiKey: string, payload: CrmAppointmentPayload): Promise<CrmSyncResult<void>>;

  pushLead(apiKey: string, lead: {
    firstName?: string;
    lastName?: string;
    email?: string;
    phone?: string;
    tags?: string[];
    source?: string;
    notes?: string;
    propertyAddress?: string;
    budget?: string;
  }): Promise<CrmSyncResult<{ externalId: string }>>;
}

const providers = new Map<string, CrmProvider>();

export function registerCrmProvider(provider: CrmProvider) {
  providers.set(provider.name, provider);
}

export function getCrmProvider(name: string): CrmProvider | undefined {
  return providers.get(name);
}

export function getAllCrmProviders(): CrmProvider[] {
  return Array.from(providers.values());
}
