import { describe, it, expect } from "vitest";
import { calculateDeadline, getNextAvailableSlots, formatSlotForSms } from "@/lib/commitment/business-hours";

describe("calculateDeadline — brokerage timezone correctness", () => {
  // Anchor "now" to a Wednesday at 12:14 PM America/Chicago = 17:14 UTC.
  const NOW = new Date("2026-05-13T17:14:00.000Z");
  const HOURS = "Mon-Fri 9am-6pm";
  const TZ = "America/Chicago";

  it("explicit '1:15 PM tomorrow' resolves to 1:15 PM in brokerage tz, not server (UTC) tz", () => {
    const detail = "callback_window: Thursday, May 14, 1:15 PM";
    const tomorrow = "tomorrow"; // include tomorrow keyword in detail
    const d = calculateDeadline(`${detail} ${tomorrow}`, HOURS, TZ, NOW);
    const formatted = formatSlotForSms(d, TZ);
    expect(formatted).toContain("1:15 PM");
    // Must NOT be 6:15 AM (UTC->Chicago of a naive setHours) or 5 AM etc.
    expect(formatted).not.toContain("5:00 AM");
    expect(formatted).not.toContain("6:15 AM");
  });

  it("'afternoon' resolves to tomorrow PM in brokerage tz", () => {
    const d = calculateDeadline("afternoon callback", HOURS, TZ, NOW);
    const formatted = formatSlotForSms(d, TZ);
    // Must be PM in Chicago, not AM.
    expect(formatted).toMatch(/PM/);
    // Must not silently land at 7am Chicago (which would happen if the
    // server-tz setHours bug returned, since 12:00 UTC = 7am Chicago).
    expect(formatted).not.toContain("7:00 AM");
  });
});

describe("getNextAvailableSlots — clean 15-min boundary", () => {
  it("does not offer raw current-minute slots like 1:19 PM", () => {
    // 12:19 PM Chicago (Wed) = 17:19 UTC
    const now = new Date("2026-05-13T17:19:00.000Z");
    const slots = getNextAvailableSlots("Mon-Fri 9am-6pm", "America/Chicago", 2, now);
    expect(slots.length).toBeGreaterThan(0);
    for (const s of slots) {
      const formatted = formatSlotForSms(s, "America/Chicago");
      // Minute portion must be one of :00 :15 :30 :45
      expect(formatted).toMatch(/:(00|15|30|45) (AM|PM)/);
      expect(formatted).not.toMatch(/:19 /);
    }
  });

  it("offers the first same-day callback slot within about 30-45 minutes when inside hours", () => {
    // 12:19 PM Chicago (Wed) + 30 min lead time = 12:49, rounded to 1:00 PM.
    const now = new Date("2026-05-13T17:19:00.000Z");
    const [first] = getNextAvailableSlots("Mon-Fri 9am-6pm", "America/Chicago", 1, now);

    expect(first).toBeDefined();
    expect(formatSlotForSms(first!, "America/Chicago")).toContain("1:00 PM");
  });

  it("rounds up to next 15-min boundary when now is :04 / :22 / :38 / :51", () => {
    for (const minutes of [4, 22, 38, 51]) {
      const mm = minutes.toString().padStart(2, "0");
      const now = new Date(`2026-05-13T15:${mm}:00.000Z`); // 10:xx AM Chicago
      const [first] = getNextAvailableSlots("Mon-Fri 9am-6pm", "America/Chicago", 1, now);
      expect(first).toBeDefined();
      const formatted = formatSlotForSms(first!, "America/Chicago");
      expect(formatted).toMatch(/:(00|15|30|45) (AM|PM)/);
    }
  });
});
