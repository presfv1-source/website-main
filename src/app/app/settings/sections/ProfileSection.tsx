"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Copy, ChevronDown, ChevronUp } from "lucide-react";
import { toast } from "sonner";
import type { Brokerage } from "@/lib/types";
import { TEXTING_SYSTEM_ID, TEXTING_SYSTEM_ID_DESC, ADVANCED_CONFIG_TITLE } from "@/lib/brokerCopy";

interface ProfileSectionProps {
  session: { name?: string; email?: string; role?: string; platformRole?: string | null } | null;
  brokerage: Brokerage;
  isAgent: boolean;
  isOwner: boolean;
  isBrokerOrAbove: boolean;
}

export function ProfileSection({ session, brokerage, isAgent, isOwner, isBrokerOrAbove }: ProfileSectionProps) {
  const [brokerageName, setBrokerageName] = useState(brokerage.name);
  const [brokerageTimezone, setBrokerageTimezone] = useState(brokerage.timezone);
  const [brokerageMarketArea, setBrokerageMarketArea] = useState(brokerage.marketArea ?? "");
  const [brokerageSpecialties, setBrokerageSpecialties] = useState(brokerage.specialties ?? "");
  const [brokerageCta, setBrokerageCta] = useState(brokerage.cta ?? "");
  const [brokerageBusinessHours, setBrokerageBusinessHours] = useState(brokerage.businessHours ?? "");
  const [twilioFromNumber] = useState(brokerage.twilioFromNumber ?? "");
  const [twilioMessagingServiceSid, setTwilioMessagingServiceSid] = useState(
    brokerage.twilioMessagingServiceSid ?? ""
  );
  const [advancedConfigExpanded, setAdvancedConfigExpanded] = useState(false);

  useEffect(() => {
    setBrokerageName(brokerage.name);
    setBrokerageTimezone(brokerage.timezone);
    setBrokerageMarketArea(brokerage.marketArea ?? "");
    setBrokerageSpecialties(brokerage.specialties ?? "");
    setBrokerageCta(brokerage.cta ?? "");
    setBrokerageBusinessHours(brokerage.businessHours ?? "");
    setTwilioMessagingServiceSid(brokerage.twilioMessagingServiceSid ?? "");
  }, [brokerage]);

  const profileSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const autoSaveProfile = useCallback(() => {
    if (profileSaveTimer.current) clearTimeout(profileSaveTimer.current);
    profileSaveTimer.current = setTimeout(async () => {
      if (!brokerageName.trim()) return;
      try {
        const res = await fetch("/api/v2/brokerage", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            name: brokerageName.trim(),
            twilioFromNumber: twilioFromNumber.trim(),
            twilioMessagingServiceSid: twilioMessagingServiceSid.trim(),
            timezone: brokerageTimezone.trim() || "America/Chicago",
            marketArea: brokerageMarketArea.trim(),
            specialties: brokerageSpecialties.trim(),
            cta: brokerageCta.trim(),
            businessHours: brokerageBusinessHours.trim(),
          }),
        });
        const data = await res.json();
        if (data.success) toast.success("Saved");
        else toast.error(data.error ?? "Failed to save");
      } catch { toast.error("Failed to save"); }
    }, 800);
  }, [brokerageName, twilioFromNumber, twilioMessagingServiceSid, brokerageTimezone, brokerageMarketArea, brokerageSpecialties, brokerageCta, brokerageBusinessHours]);

  useEffect(() => {
    if (
      brokerageName !== brokerage.name ||
      brokerageTimezone !== (brokerage.timezone ?? "") ||
      brokerageMarketArea !== (brokerage.marketArea ?? "") ||
      brokerageSpecialties !== (brokerage.specialties ?? "") ||
      brokerageCta !== (brokerage.cta ?? "") ||
      brokerageBusinessHours !== (brokerage.businessHours ?? "")
    ) {
      autoSaveProfile();
    }
    return () => { if (profileSaveTimer.current) clearTimeout(profileSaveTimer.current); };
  }, [brokerageName, brokerageTimezone, brokerageMarketArea, brokerageSpecialties, brokerageCta, brokerageBusinessHours]);

  return (
    <div>
      {isAgent ? (
        <>
          <h3 className="text-lg font-semibold text-[#111] mb-1">Your Profile</h3>
          <p className="text-sm text-[#888] mb-6">Your account information. Contact your broker to make changes.</p>
          <div className="grid gap-6 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="agent-name" className="text-sm font-medium text-[#555]">Your name</Label>
              <Input id="agent-name" value={session?.name ?? ""} disabled className="h-11 text-sm rounded-xl bg-[#f8f8f8]" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="agent-email" className="text-sm font-medium text-[#555]">Email</Label>
              <Input id="agent-email" value={session?.email ?? ""} disabled className="h-11 text-sm rounded-xl bg-[#f8f8f8]" />
            </div>
          </div>
        </>
      ) : (
        <>
          <h3 className="text-lg font-semibold text-[#111] mb-1">Brokerage Profile</h3>
          <p className="text-sm text-[#888] mb-6">Your brokerage details. The AI uses this information during conversations with leads.</p>

          <div className="space-y-8">
            <div className="grid gap-6 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="brokerage-name" className="text-sm font-medium text-[#555]">Brokerage name</Label>
                <Input id="brokerage-name" value={brokerageName} onChange={(e) => setBrokerageName(e.target.value)} className="h-11 text-sm rounded-xl" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="brokerage-tz" className="text-sm font-medium text-[#555]">Timezone</Label>
                <Input id="brokerage-tz" value={brokerageTimezone} onChange={(e) => setBrokerageTimezone(e.target.value)} placeholder="America/Chicago" className="h-11 text-sm rounded-xl" />
              </div>
            </div>

            <div className="grid gap-6 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="brokerage-market" className="text-sm font-medium text-[#555]">Market area</Label>
                <Input id="brokerage-market" value={brokerageMarketArea} onChange={(e) => setBrokerageMarketArea(e.target.value)} placeholder="e.g. Houston, TX" className="h-11 text-sm rounded-xl" />
                <p className="text-xs text-[#aaa] mt-1">The AI will reference this area naturally in conversations</p>
              </div>
              {isOwner && (
                <div className="space-y-2">
                  <Label htmlFor="twilio-from" className="text-sm font-medium text-[#555]">Business texting number</Label>
                  <div className="flex gap-2">
                    <Input id="twilio-from" value={twilioFromNumber} readOnly className="flex-1 h-11 text-sm rounded-xl bg-[#f8f8f8] cursor-default" />
                    <Button type="button" variant="outline" size="sm" className="shrink-0 h-11 w-11 p-0 rounded-xl" onClick={() => { if (twilioFromNumber) { navigator.clipboard.writeText(twilioFromNumber); toast.success("Copied"); } }}>
                      <Copy className="h-4 w-4" />
                    </Button>
                  </div>
                  <p className="text-xs text-[#aaa] mt-1">The number leads receive messages from</p>
                </div>
              )}
            </div>

            {isOwner && (
              <div className="rounded-xl border border-[#eee] overflow-hidden">
                <button
                  type="button"
                  className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-[#fafafa] transition-colors"
                  onClick={() => setAdvancedConfigExpanded(!advancedConfigExpanded)}
                >
                  <span className="text-sm font-medium text-[#555]">{ADVANCED_CONFIG_TITLE}</span>
                  {advancedConfigExpanded ? <ChevronUp className="h-4 w-4 text-[#bbb]" /> : <ChevronDown className="h-4 w-4 text-[#bbb]" />}
                </button>
                {advancedConfigExpanded && (
                  <div className="border-t border-[#eee] px-4 py-4">
                    <div className="space-y-2">
                      <Label htmlFor="twilio-msg-sid" className="text-sm font-medium text-[#555]">
                        {TEXTING_SYSTEM_ID}
                      </Label>
                      <Input
                        id="twilio-msg-sid"
                        value={twilioMessagingServiceSid}
                        onChange={(e) => setTwilioMessagingServiceSid(e.target.value)}
                        onBlur={autoSaveProfile}
                        placeholder="MGxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                        className="h-11 text-sm rounded-xl font-mono"
                      />
                      <p className="text-xs text-[#aaa] mt-1">{TEXTING_SYSTEM_ID_DESC}</p>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="border-t border-[#eee] pt-8">
              <h4 className="text-base font-semibold text-[#111] mb-1">AI Context</h4>
              <p className="text-sm text-[#888] mb-5">Help the AI have better conversations by providing context about your brokerage.</p>

              <div className="grid gap-6 md:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="brokerage-specialties" className="text-sm font-medium text-[#555]">Specialties</Label>
                  <Input id="brokerage-specialties" value={brokerageSpecialties} onChange={(e) => setBrokerageSpecialties(e.target.value)} placeholder="e.g. Luxury homes, first-time buyers, investment" className="h-11 text-sm rounded-xl" />
                  <p className="text-xs text-[#aaa] mt-1">Helps the AI reference your strengths in conversations</p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="brokerage-cta" className="text-sm font-medium text-[#555]">Preferred call-to-action</Label>
                  <Input id="brokerage-cta" value={brokerageCta} onChange={(e) => setBrokerageCta(e.target.value)} placeholder="e.g. Schedule a showing, Free home valuation" className="h-11 text-sm rounded-xl" />
                  <p className="text-xs text-[#aaa] mt-1">The AI will use this when nudging leads toward next steps</p>
                </div>
              </div>

              <div className="mt-6 space-y-2">
                <Label htmlFor="brokerage-hours" className="text-sm font-medium text-[#555]">Callback Availability</Label>
                <Input id="brokerage-hours" value={brokerageBusinessHours} onChange={(e) => setBrokerageBusinessHours(e.target.value)} placeholder="e.g. Mon-Fri 9am-6pm, Sat 10am-2pm" className="h-11 text-sm rounded-xl" />
                <p className="text-xs text-[#aaa] mt-1">Only used to generate callback time slots. The AI still replies to leads 24/7 — these hours do not gate inbound responses.</p>
              </div>
            </div>

            <p className="text-xs text-[#bbb]">Changes are saved automatically</p>
          </div>
        </>
      )}
    </div>
  );
}
