export type StaleBucket = "fresh" | "recent" | "warming" | "stale" | "cold" | "unknown";

export interface StaleInfo {
  days: number | null;
  bucket: StaleBucket;
  label: string;
}

/**
 * Compute the staleness bucket for a lead based on its last contact timestamp.
 *
 * Buckets and color coding (per task spec):
 *   - <24h  → green   ("fresh")
 *   - 1–3d  → yellow  ("recent")
 *   - 4–7d  → orange  ("warming")
 *   - >7d   → red     ("stale" / "cold")
 *   - never → gray    ("unknown")
 */
export function computeStaleness(
  lastContactAt: string | Date | null | undefined,
  now: Date = new Date()
): StaleInfo {
  if (!lastContactAt) {
    return { days: null, bucket: "unknown", label: "Never" };
  }
  const last = lastContactAt instanceof Date ? lastContactAt : new Date(lastContactAt);
  if (isNaN(last.getTime())) {
    return { days: null, bucket: "unknown", label: "Never" };
  }

  const diffMs = now.getTime() - last.getTime();
  const days = Math.max(0, diffMs / (24 * 60 * 60 * 1000));
  const wholeDays = Math.floor(days);

  if (days < 1) {
    const hours = Math.max(0, Math.floor(diffMs / (60 * 60 * 1000)));
    return {
      days: wholeDays,
      bucket: "fresh",
      label: hours < 1 ? "<1h" : `${hours}h`,
    };
  }
  if (days <= 3) {
    return { days: wholeDays, bucket: "recent", label: `${wholeDays}d` };
  }
  if (days <= 7) {
    return { days: wholeDays, bucket: "warming", label: `${wholeDays}d` };
  }
  return { days: wholeDays, bucket: "stale", label: `${wholeDays}d` };
}

export const STALENESS_STYLES: Record<StaleBucket, { dot: string; text: string; bg: string; border: string }> = {
  fresh: { dot: "bg-emerald-500", text: "text-emerald-700", bg: "bg-emerald-50", border: "border-emerald-200" },
  recent: { dot: "bg-yellow-500", text: "text-yellow-700", bg: "bg-yellow-50", border: "border-yellow-200" },
  warming: { dot: "bg-orange-500", text: "text-orange-700", bg: "bg-orange-50", border: "border-orange-200" },
  stale: { dot: "bg-red-500", text: "text-red-700", bg: "bg-red-50", border: "border-red-200" },
  cold: { dot: "bg-red-500", text: "text-red-700", bg: "bg-red-50", border: "border-red-200" },
  unknown: { dot: "bg-gray-300", text: "text-gray-400", bg: "bg-gray-50", border: "border-gray-200" },
};
