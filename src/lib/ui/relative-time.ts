/**
 * Broker-facing relative-time formatters.
 *
 * Rule (from the 2026-05-19 UI audit): never render raw minutes for
 * intervals longer than ~2 hours. A countdown badge showing "5797m
 * overdue" is unreadable — it must coarsen to hours, then days.
 *
 * Centralised here so every surface (SLA countdown, lead drawer, full
 * lead page, dashboard) speaks the same language.
 */

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/**
 * Coarsen a positive elapsed/remaining duration to a short human string.
 * Always returns minutes < 60, hours < 24, days otherwise. Caller decides
 * which suffix (e.g. "ago", "left", "overdue") to append.
 */
export function formatDurationShort(diffMs: number): string {
  const ms = Math.max(0, diffMs);
  if (ms < MIN) return "just now";
  if (ms < HOUR) return `${Math.floor(ms / MIN)}m`;
  if (ms < DAY) return `${Math.floor(ms / HOUR)}h`;
  return `${Math.floor(ms / DAY)}d`;
}

/** "5m ago" / "3h ago" / "4d ago". Stable across timezones. */
export function formatRelativePast(iso: string | Date | null | undefined): string {
  if (!iso) return "—";
  const t = iso instanceof Date ? iso.getTime() : new Date(iso).getTime();
  if (!Number.isFinite(t)) return "—";
  const diff = Date.now() - t;
  if (diff < MIN) return "just now";
  return `${formatDurationShort(diff)} ago`;
}

/**
 * Countdown string for a future deadline. Returns null when there is no
 * deadline, "Overdue" (or "Overdue · Nd" / "Overdue · Nh") when past.
 */
export function formatDeadlineCountdown(
  deadline: string | Date | null | undefined,
): string | null {
  if (!deadline) return null;
  const t = deadline instanceof Date ? deadline.getTime() : new Date(deadline).getTime();
  if (!Number.isFinite(t)) return null;
  const diff = t - Date.now();
  if (diff > 0) return `${formatDurationShort(diff)} left`;
  // Past due — short, never raw minutes for long gaps.
  const overdue = -diff;
  if (overdue < HOUR) return "Overdue";
  if (overdue < DAY) return `Overdue · ${Math.floor(overdue / HOUR)}h`;
  return `Overdue · ${Math.floor(overdue / DAY)}d`;
}

/**
 * "Last seen" copy for the snapshot grid. Coarse on purpose — brokers
 * don't need minute resolution and the older "Engagement: Active today"
 * phrasing was misleading.
 */
export function formatLastSeen(iso: string | Date | null | undefined): string {
  if (!iso) return "—";
  const t = iso instanceof Date ? iso.getTime() : new Date(iso).getTime();
  if (!Number.isFinite(t)) return "—";
  const diff = Date.now() - t;
  if (diff < DAY) return "today";
  if (diff < 2 * DAY) return "yesterday";
  const days = Math.floor(diff / DAY);
  if (days < 7) return `${days}d ago`;
  if (days < 30) return `${Math.floor(days / 7)}w ago`;
  return `${Math.floor(days / 30)}mo ago`;
}
