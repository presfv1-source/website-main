export interface ClaimActorSnapshot {
  brokerageId: string | null;
  isActive: boolean;
  deletedAt: Date | null;
}

export function isClaimActorEligible(
  actor: ClaimActorSnapshot | null | undefined,
  leadBrokerageId: string,
): boolean {
  return !!actor &&
    actor.isActive &&
    actor.deletedAt === null &&
    actor.brokerageId === leadBrokerageId;
}

export function getClaimTokenLifecycleError(
  token: { usedAt: Date | null; expiresAt: Date },
  now: Date,
): "already_claimed" | "expired" | null {
  if (token.usedAt) return "already_claimed";
  if (token.expiresAt.getTime() < now.getTime()) return "expired";
  return null;
}
