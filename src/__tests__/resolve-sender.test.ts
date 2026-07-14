import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolveSender } from "@/lib/sms/sender";

describe("resolveSender — Twilio sender pinning precedence", () => {
  const prevService = process.env.TWILIO_MESSAGING_SERVICE_SID;
  const prevFrom = process.env.TWILIO_FROM_NUMBER;

  beforeEach(() => {
    delete process.env.TWILIO_MESSAGING_SERVICE_SID;
    delete process.env.TWILIO_FROM_NUMBER;
  });

  afterEach(() => {
    if (prevService === undefined) delete process.env.TWILIO_MESSAGING_SERVICE_SID;
    else process.env.TWILIO_MESSAGING_SERVICE_SID = prevService;
    if (prevFrom === undefined) delete process.env.TWILIO_FROM_NUMBER;
    else process.env.TWILIO_FROM_NUMBER = prevFrom;
  });

  it("passes BOTH from + messagingServiceSid when both are supplied (brokerage conversation → pinned)", () => {
    const s = resolveSender({ from: "+18327803970", messagingServiceSid: "MG123" });
    expect(s).toEqual({ from: "+18327803970", messagingServiceSid: "MG123" });
  });

  it("returns from only when just a from-number is supplied (demo stays unpinned, no env service force-combined)", () => {
    process.env.TWILIO_MESSAGING_SERVICE_SID = "MGenv";
    const s = resolveSender({ from: "+14093122980" });
    expect(s).toEqual({ from: "+14093122980" });
  });

  it("returns messagingServiceSid only when just a service is supplied", () => {
    const s = resolveSender({ messagingServiceSid: "MG123" });
    expect(s).toEqual({ messagingServiceSid: "MG123" });
  });

  it("falls back to the env messaging service when the caller supplies neither", () => {
    process.env.TWILIO_MESSAGING_SERVICE_SID = "MGenv";
    process.env.TWILIO_FROM_NUMBER = "+15550000000";
    const s = resolveSender({});
    expect(s).toEqual({ messagingServiceSid: "MGenv" });
  });

  it("falls back to the env from-number when no caller sender and no env service", () => {
    process.env.TWILIO_FROM_NUMBER = "+15550000000";
    const s = resolveSender({ from: null, messagingServiceSid: null });
    expect(s).toEqual({ from: "+15550000000" });
  });

  it("returns null when nothing usable is available", () => {
    expect(resolveSender({})).toBeNull();
    expect(resolveSender({ from: "   ", messagingServiceSid: "  " })).toBeNull();
  });
});
