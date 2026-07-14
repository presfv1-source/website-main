type FubWritebackBacklog = { pending: number; processing: number; failed: number; dead: number };

export function buildFubConnectionHealth(input: {
  config: Record<string, unknown>;
  lastError: string | null;
  webhookContractReady: boolean;
  verifiedWebhookEvents: string[];
  accountIdentifier?: string | null;
  backlog: FubWritebackBacklog;
}) {
  const { config, lastError, webhookContractReady, verifiedWebhookEvents, backlog } = input;
  const webhookIds = config.fubWebhookIds && typeof config.fubWebhookIds === "object"
    ? config.fubWebhookIds as Record<string, unknown>
    : {};
  const registeredEvents = ["peopleCreated", "peopleUpdated"].filter(
    (event) => typeof webhookIds[event] === "string" && !!webhookIds[event],
  );
  const lastReceivedAt = typeof config.lastInboundAt === "string" ? config.lastInboundAt : null;
  const lastWritebackAt = typeof config.lastWritebackAt === "string" ? config.lastWritebackAt : null;
  const queuedWritebacks = backlog.pending + backlog.processing + backlog.failed;
  const intakeSetupStatus = webhookContractReady
    && registeredEvents.length === 2
    && verifiedWebhookEvents.length === 2
    ? "ready"
    : registeredEvents.length > 0
      ? "partial"
      : "missing";
  const intakeLiveStatus = lastReceivedAt ? "verified" : "untested";
  const writebackStatus = backlog.dead > 0
    ? "attention"
    : queuedWritebacks > 0
      ? "retrying"
      : lastWritebackAt
        ? "verified"
        : "untested";

  return {
    connected: true,
    enabled: config.enabled !== false,
    accountIdentifier: input.accountIdentifier
      ?? (typeof config.fubAccountId === "string" && config.fubAccountId
        ? config.fubAccountId
        : null),
    credential: {
      status: config.lastCredentialCheckStatus === "failed" || (lastError && /credential|oauth|401|403/i.test(lastError))
        ? "attention"
        : typeof config.lastCredentialCheckAt === "string"
          ? "verified"
          : "unchecked",
      lastCheckedAt: typeof config.lastCredentialCheckAt === "string" ? config.lastCredentialCheckAt : null,
    },
    intake: {
      setupStatus: intakeSetupStatus,
      liveStatus: intakeLiveStatus,
      registeredEvents,
      verifiedEvents: verifiedWebhookEvents,
      lastReceivedAt,
      lastReconciledAt: typeof config.lastReconciliationAt === "string" ? config.lastReconciliationAt : null,
    },
    writeback: {
      status: writebackStatus,
      queued: queuedWritebacks,
      dead: backlog.dead,
      lastSucceededAt: lastWritebackAt,
    },
  };
}
