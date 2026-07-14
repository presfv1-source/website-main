const DEFAULT_HOURS = { days: [1, 2, 3, 4, 5], start: 9, end: 17 };
const SLOT_MINUTES = 15;
const MIN_LEAD_TIME_MS = 30 * 60 * 1000;

interface DayTimeRange {
  days: number[];
  start: number;
  end: number;
}

export function parseBusinessHours(raw: string | null | undefined): DayTimeRange {
  if (!raw || raw.trim() === "") return DEFAULT_HOURS;

  const lower = raw.toLowerCase().trim();

  const dayAbbrevMap: Record<string, number> = {
    sun: 0, sunday: 0,
    mon: 1, monday: 1,
    tue: 2, tues: 2, tuesday: 2,
    wed: 3, wednesday: 3,
    thu: 4, thur: 4, thurs: 4, thursday: 4,
    fri: 5, friday: 5,
    sat: 6, saturday: 6,
  };

  let days = DEFAULT_HOURS.days;
  let start = DEFAULT_HOURS.start;
  let end = DEFAULT_HOURS.end;

  const dayRangeMatch = lower.match(/(mon|tue|wed|thu|fri|sat|sun)\w*\s*[-–to]+\s*(mon|tue|wed|thu|fri|sat|sun)\w*/i);
  if (dayRangeMatch) {
    const startDay = dayAbbrevMap[dayRangeMatch[1].toLowerCase().slice(0, 3)] ?? 1;
    const endDay = dayAbbrevMap[dayRangeMatch[2].toLowerCase().slice(0, 3)] ?? 5;
    days = [];
    for (let d = startDay; d <= endDay; d++) days.push(d);
    if (days.length === 0) days = DEFAULT_HOURS.days;
  }

  const timeMatch = lower.match(/(\d{1,2})\s*(?::(\d{2}))?\s*(am|pm)?\s*[-–to]+\s*(\d{1,2})\s*(?::(\d{2}))?\s*(am|pm)?/i);
  if (timeMatch) {
    let sHour = parseInt(timeMatch[1]);
    const sAmPm = timeMatch[3]?.toLowerCase();
    let eHour = parseInt(timeMatch[4]);
    const eAmPm = timeMatch[6]?.toLowerCase();

    if (sAmPm === "pm" && sHour !== 12) sHour += 12;
    if (sAmPm === "am" && sHour === 12) sHour = 0;
    if (eAmPm === "pm" && eHour !== 12) eHour += 12;
    if (eAmPm === "am" && eHour === 12) eHour = 0;

    if (sHour >= 0 && sHour <= 23 && eHour >= 0 && eHour <= 23 && sHour < eHour) {
      start = sHour;
      end = eHour;
    }
  }

  return { days, start, end };
}

interface AgentAvailability {
  workingDays?: number[] | null;
  workingHoursStart?: number | null;
  workingHoursEnd?: number | null;
  timezone?: string | null;
}

export function mergeAgentAvailability(
  businessHoursStr: string | null | undefined,
  agent?: AgentAvailability | null
): { range: DayTimeRange; timezone: string } {
  const brokerageRange = parseBusinessHours(businessHoursStr);

  if (!agent) {
    return { range: brokerageRange, timezone: "America/New_York" };
  }

  const agentDays = agent.workingDays && agent.workingDays.length > 0
    ? agent.workingDays
    : brokerageRange.days;
  const agentStart = agent.workingHoursStart ?? brokerageRange.start;
  const agentEnd = agent.workingHoursEnd ?? brokerageRange.end;

  const intersectedDays = agentDays.filter((d) => brokerageRange.days.includes(d));
  const effectiveDays = intersectedDays.length > 0 ? intersectedDays : agentDays;
  const effectiveStart = Math.max(agentStart, brokerageRange.start);
  const effectiveEnd = Math.min(agentEnd, brokerageRange.end);

  return {
    range: {
      days: effectiveDays,
      start: effectiveStart < effectiveEnd ? effectiveStart : agentStart,
      end: effectiveStart < effectiveEnd ? effectiveEnd : agentEnd,
    },
    timezone: agent.timezone ?? "America/New_York",
  };
}

export function getNextAvailableSlots(
  businessHoursStr: string | null | undefined,
  timezone: string = "America/New_York",
  count: number = 2,
  now?: Date,
  agent?: AgentAvailability | null
): Date[] {
  const merged = agent
    ? mergeAgentAvailability(businessHoursStr, agent)
    : { range: parseBusinessHours(businessHoursStr), timezone };
  const range = merged.range;
  const effectiveTz = agent ? merged.timezone : timezone;
  const currentTime = now ?? new Date();
  const minTime = new Date(currentTime.getTime() + MIN_LEAD_TIME_MS);

  const slots: Date[] = [];
  let cursor = new Date(minTime);

  for (let attempts = 0; attempts < 200 && slots.length < count; attempts++) {
    const tzStr = cursor.toLocaleString("en-US", { timeZone: effectiveTz });
    const tzDate = new Date(tzStr);
    const dayOfWeek = tzDate.getDay();
    const hour = tzDate.getHours();
    const minutes = tzDate.getMinutes();

    if (!range.days.includes(dayOfWeek)) {
      cursor = advanceToNextDay(cursor, effectiveTz, range);
      continue;
    }

    if (hour < range.start) {
      const diff = range.start - hour;
      cursor = new Date(cursor.getTime() + diff * 60 * 60 * 1000 - minutes * 60 * 1000);
      continue;
    }

    if (hour >= range.end) {
      cursor = advanceToNextDay(cursor, effectiveTz, range);
      continue;
    }

    // Round cursor UP to the next clean 15-minute boundary. The previous
    // implementation here had a logically-dead branch that left the cursor
    // unrounded, so the system would offer leads "callback at 1:19 PM" /
    // "4:19 PM" based on the current wall-clock minute. Slots must always
    // land on :00 / :15 / :30 / :45 so the SMS reads professionally.
    const remainder = minutes % SLOT_MINUTES;
    if (remainder !== 0) {
      cursor = new Date(cursor.getTime() + (SLOT_MINUTES - remainder) * 60 * 1000);
      continue;
    }
    // Also drop any stray seconds/ms that may have crept in from earlier
    // cursor arithmetic so the resulting Date is exactly on the boundary.
    if (cursor.getUTCSeconds() !== 0 || cursor.getUTCMilliseconds() !== 0) {
      cursor = new Date(Math.ceil(cursor.getTime() / 60000) * 60000);
      continue;
    }

    slots.push(new Date(cursor));
    // Spread slots: jump forward enough that the next slot lands in a
    // different part of the day or on a different day. Avoid offering
    // two consecutive 30-min windows back-to-back.
    cursor = new Date(cursor.getTime() + 3 * 60 * 60 * 1000);
    const cursorTzStr = cursor.toLocaleString("en-US", { timeZone: effectiveTz });
    const cursorTz = new Date(cursorTzStr);
    if (cursorTz.getHours() >= range.end) {
      cursor = advanceToNextDay(cursor, effectiveTz, range);
    }
  }

  return slots;
}

function advanceToNextDay(cursor: Date, timezone: string, range: DayTimeRange): Date {
  const tzStr = cursor.toLocaleString("en-US", { timeZone: timezone });
  const tzDate = new Date(tzStr);
  const hoursUntilMidnight = 24 - tzDate.getHours();
  let next = new Date(cursor.getTime() + hoursUntilMidnight * 60 * 60 * 1000 - tzDate.getMinutes() * 60 * 1000 - tzDate.getSeconds() * 1000);

  for (let d = 0; d < 8; d++) {
    const nextTzStr = next.toLocaleString("en-US", { timeZone: timezone });
    const nextTzDate = new Date(nextTzStr);
    if (range.days.includes(nextTzDate.getDay())) {
      return new Date(next.getTime() + range.start * 60 * 60 * 1000);
    }
    next = new Date(next.getTime() + 24 * 60 * 60 * 1000);
  }

  return new Date(next.getTime() + range.start * 60 * 60 * 1000);
}

export function calculateDeadline(
  commitmentDetail: string | null | undefined,
  businessHoursStr: string | null | undefined,
  timezone: string = "America/New_York",
  now?: Date,
  agent?: AgentAvailability | null
): Date {
  const currentTime = now ?? new Date();
  const detail = (commitmentDetail ?? "").toLowerCase();

  if (detail.includes("asap") || detail.includes("call me now") || detail.includes("right away")) {
    return new Date(currentTime.getTime() + 15 * 60 * 1000);
  }

  const timeMatch = detail.match(/(\d{1,2})\s*(?::(\d{2}))?\s*(am|pm)/i);
  if (timeMatch) {
    let hour = parseInt(timeMatch[1]);
    const minute = timeMatch[2] ? parseInt(timeMatch[2]) : 0;
    const ampm = timeMatch[3].toLowerCase();
    if (ampm === "pm" && hour !== 12) hour += 12;
    if (ampm === "am" && hour === 12) hour = 0;

    // CRITICAL: compose the wall-clock time in the BROKERAGE timezone, not
    // the server's local tz. `Date.setHours` operates on the runtime's local
    // zone (UTC in production), which historically caused a Chicago
    // brokerage's "1:15 PM" slot to be stored/rendered as a different
    // wall-clock time entirely.
    const isTomorrow = detail.includes("tomorrow");
    const baseDay = isTomorrow
      ? new Date(currentTime.getTime() + 24 * 60 * 60 * 1000)
      : currentTime;
    const target = composeWallClockInTz(baseDay, hour, minute, timezone);
    if (target && target > currentTime) return target;
  }

  if (detail.includes("morning")) {
    const slots = getNextAvailableSlots(businessHoursStr, timezone, 1, currentTime, agent);
    return slots[0] ?? getNextBusinessDayMorning(currentTime, businessHoursStr, timezone);
  }

  if (detail.includes("afternoon")) {
    const merged = mergeAgentAvailability(businessHoursStr, agent);
    const afternoonStart = Math.max(12, merged.range.start);
    // Compose tomorrow at `afternoonStart` in the BROKERAGE tz, not the
    // server's local tz. Using Date.setHours here would silently put the
    // deadline at e.g. "8:00 AM" for a Chicago brokerage when the server
    // runs in UTC.
    const tomorrow = new Date(currentTime.getTime() + 24 * 60 * 60 * 1000);
    const target = composeWallClockInTz(tomorrow, afternoonStart, 0, timezone);
    if (target) return target;
    // Fallback (should not happen): preserve old behavior.
    const fallback = new Date(currentTime);
    fallback.setDate(fallback.getDate() + 1);
    fallback.setHours(afternoonStart, 0, 0, 0);
    return fallback;
  }

  if (detail.includes("priority callback") || detail.includes("priority")) {
    const slots = getNextAvailableSlots(businessHoursStr, timezone, 1, currentTime, agent);
    if (slots[0]) {
      return new Date(slots[0].getTime() + 30 * 60 * 1000);
    }
  }

  return getNextBusinessDayMorning(currentTime, businessHoursStr, timezone);
}

export function getNextBusinessDayMorning(
  now: Date,
  businessHoursStr: string | null | undefined,
  timezone: string
): Date {
  const range = parseBusinessHours(businessHoursStr);
  const target = new Date(now);
  target.setDate(target.getDate() + 1);

  for (let d = 0; d < 8; d++) {
    const tzStr = target.toLocaleString("en-US", { timeZone: timezone });
    const tzDate = new Date(tzStr);
    if (range.days.includes(tzDate.getDay())) {
      target.setHours(10, 0, 0, 0);
      return target;
    }
    target.setDate(target.getDate() + 1);
  }

  target.setHours(10, 0, 0, 0);
  return target;
}

/**
 * Compose a wall-clock time (hour:minute) on the calendar day of `baseDay`
 * (interpreted in `timezone`) and return the corresponding UTC Date. Avoids
 * `Date.setHours`, which silently uses the runtime's local tz (UTC in prod)
 * and mis-renders confirmations for any non-UTC brokerage.
 */
function composeWallClockInTz(baseDay: Date, hour: number, minute: number, timezone: string): Date | null {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(baseDay);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
    const y = parseInt(get("year"), 10);
    const m = parseInt(get("month"), 10);
    const d = parseInt(get("day"), 10);
    if (!y || !m || !d) return null;
    const utcGuess = Date.UTC(y, m - 1, d, hour, minute, 0, 0);
    // Determine tz offset at that moment to convert wall-clock back to UTC.
    const dtf = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
    });
    const guessDate = new Date(utcGuess);
    const dp: Record<string, string> = {};
    for (const p of dtf.formatToParts(guessDate)) dp[p.type] = p.value;
    const asUtc = Date.UTC(
      parseInt(dp.year, 10),
      parseInt(dp.month, 10) - 1,
      parseInt(dp.day, 10),
      parseInt(dp.hour === "24" ? "0" : dp.hour, 10),
      parseInt(dp.minute, 10),
      parseInt(dp.second, 10),
    );
    const offsetMs = asUtc - guessDate.getTime();
    return new Date(utcGuess - offsetMs);
  } catch {
    return null;
  }
}

export function formatSlotForSms(date: Date, timezone: string = "America/New_York"): string {
  return date.toLocaleString("en-US", {
    timeZone: timezone,
    weekday: "long",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}
