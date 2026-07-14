import { describe, it, expect } from "vitest";
import {
  resolveOwnerChannels,
  DEFAULT_NOTIFICATION_PREFS,
  type NotificationPrefs,
} from "@/lib/notifications/preferences";

function prefs(overrides: Partial<NotificationPrefs> = {}): NotificationPrefs {
  return { ...DEFAULT_NOTIFICATION_PREFS, ...overrides };
}

const owner = { id: "u1", phone: "+15555550100", email: "o@example.com" };
const ownerNoPhone = { id: "u1", phone: null, email: "o@example.com" };
const ownerNoEmail = { id: "u1", phone: "+15555550100", email: null };
const brokerage = { twilioFromNumber: "+15555551111", twilioMessagingServiceSid: null };
const brokerageNoFrom = { twilioFromNumber: null, twilioMessagingServiceSid: null };

describe("resolveOwnerChannels", () => {
  it("sends on both channels with defaults + valid contact", () => {
    const r = resolveOwnerChannels(owner, brokerage, "qualified_lead", prefs());
    expect(r.sms.send).toBe(true);
    expect(r.email.send).toBe(true);
    expect(r.skipReasons).toEqual([]);
  });

  it("notify_via=email suppresses SMS and records reason", () => {
    const r = resolveOwnerChannels(owner, brokerage, "qualified_lead", prefs({ notifyVia: "email" }));
    expect(r.sms.send).toBe(false);
    expect(r.sms.reason).toBe("notify_via_excludes_channel");
    expect(r.email.send).toBe(true);
  });

  it("notify_via=sms suppresses email and records reason", () => {
    const r = resolveOwnerChannels(owner, brokerage, "qualified_lead", prefs({ notifyVia: "sms" }));
    expect(r.sms.send).toBe(true);
    expect(r.email.send).toBe(false);
    expect(r.email.reason).toBe("notify_via_excludes_channel");
  });

  it("per-event SMS toggle off blocks SMS", () => {
    const r = resolveOwnerChannels(owner, brokerage, "qualified_lead", prefs({ smsQualifiedLead: false }));
    expect(r.sms.send).toBe(false);
    expect(r.sms.reason).toBe("channel_disabled_by_pref");
    expect(r.email.send).toBe(true);
  });

  it("per-event email toggle off blocks email", () => {
    const r = resolveOwnerChannels(owner, brokerage, "appointment_booked", prefs({ emailAppointmentBooked: false }));
    expect(r.email.send).toBe(false);
    expect(r.email.reason).toBe("channel_disabled_by_pref");
  });

  it("missing phone blocks SMS with owner_missing_phone", () => {
    const r = resolveOwnerChannels(ownerNoPhone, brokerage, "qualified_lead", prefs());
    expect(r.sms.send).toBe(false);
    expect(r.sms.reason).toBe("owner_missing_phone");
    expect(r.email.send).toBe(true);
  });

  it("missing brokerage from-number blocks SMS with brokerage_missing_from_number", () => {
    const r = resolveOwnerChannels(owner, brokerageNoFrom, "qualified_lead", prefs());
    expect(r.sms.send).toBe(false);
    expect(r.sms.reason).toBe("brokerage_missing_from_number");
  });

  it("messaging service SID alone satisfies SMS channel availability", () => {
    const r = resolveOwnerChannels(
      owner,
      { twilioFromNumber: null, twilioMessagingServiceSid: "MGabc" },
      "qualified_lead",
      prefs(),
    );
    expect(r.sms.send).toBe(true);
  });

  it("missing email blocks email with owner_missing_email", () => {
    const r = resolveOwnerChannels(ownerNoEmail, brokerage, "qualified_lead", prefs());
    expect(r.email.send).toBe(false);
    expect(r.email.reason).toBe("owner_missing_email");
  });

  it("daily_digest with default sms toggle (off) blocks SMS", () => {
    const r = resolveOwnerChannels(owner, brokerage, "daily_digest", prefs());
    expect(r.sms.send).toBe(false);
    expect(r.sms.reason).toBe("channel_disabled_by_pref");
    expect(r.email.send).toBe(true);
  });

  it("accumulates multiple skip reasons in skipReasons", () => {
    const r = resolveOwnerChannels(ownerNoPhone, brokerage, "qualified_lead", prefs({ emailQualifiedLead: false }));
    expect(r.skipReasons).toContain("owner_missing_phone");
    expect(r.skipReasons).toContain("channel_disabled_by_pref");
  });

  it("null brokerage is treated as missing SMS channel", () => {
    const r = resolveOwnerChannels(owner, null, "qualified_lead", prefs());
    expect(r.sms.send).toBe(false);
    expect(r.sms.reason).toBe("brokerage_missing_from_number");
    expect(r.email.send).toBe(true);
  });
});
