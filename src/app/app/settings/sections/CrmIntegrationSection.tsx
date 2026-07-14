"use client";

import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Copy, RefreshCw, Send, Shield, ExternalLink, Eye, EyeOff, ChevronDown, ChevronUp, AlertTriangle, Settings2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { motion, AnimatePresence } from "framer-motion";
import { CrmPickerGrid } from "@/components/shared/CrmPickerGrid";
import {
  CRM_SECTION_TITLE,
  CRM_INTAKE_SUBHEADING,
  CRM_SETUP_GUIDE_LABEL,
  LEAD_INTAKE_LINK,
  SECURE_INTAKE_KEY,
  SECRET_REGEN_TOAST,
  SECRET_NOT_CONFIGURED,
  REGEN_KEY_LABEL,
  EXAMPLE_LEAD_DATA_TITLE,
  EXAMPLE_LEAD_DATA_DESC,
  INTAKE_LOG_TITLE,
  INTAKE_LOG_SUBTITLE,
  INTAKE_LOG_EMPTY,
  INTAKE_LOG_EMPTY_DESC,
  INTAKE_LOG_NOTE_HEADER,
  TEST_SEND_DESC,
  TEST_SEND_BUTTON_LABEL,
  ADVANCED_SETUP_TITLE,
  ADVANCED_SETUP_DESC,
  LEAD_DATA,
} from "@/lib/brokerCopy";

interface IntakeLogEntry {
  id: string;
  source: string | null;
  phone: string | null;
  status: string;
  errorMessage: string | null;
  receivedAt: string;
  externalLeadId?: string | null;
}

interface CrmIntegrationSectionProps {
  brokerage: {
    id: string;
    webhookSecret?: string;
    assumeConsentForCrmImports?: boolean;
    importConsentOverride?: boolean;
    importConsentSource?: string;
  };
}

const IMPORT_CONSENT_SOURCE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "", label: "Not specified" },
  { value: "crm_legacy", label: "Existing CRM relationship" },
  { value: "broker_attestation", label: "Broker attestation (we have prior consent)" },
  { value: "captured_at_signup", label: "Consent captured at lead signup" },
  { value: "double_opt_in", label: "Double opt-in confirmation" },
  { value: "other", label: "Other / documented elsewhere" },
];

export function CrmIntegrationSection({ brokerage }: CrmIntegrationSectionProps) {
  const [secret, setSecret] = useState(brokerage.webhookSecret ?? "");
  const [secretVisible, setSecretVisible] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [confirmRegen, setConfirmRegen] = useState(false);
  const [assumeConsent, setAssumeConsent] = useState(
    brokerage.importConsentOverride ?? brokerage.assumeConsentForCrmImports ?? false,
  );
  const [consentSaving, setConsentSaving] = useState(false);
  const [importConsentSource, setImportConsentSource] = useState<string>(brokerage.importConsentSource ?? "");
  const [sourceSaving, setSourceSaving] = useState(false);
  const [payloadExpanded, setPayloadExpanded] = useState(false);
  const [intakeLogs, setIntakeLogs] = useState<IntakeLogEntry[]>([]);
  const [logsLoading, setLogsLoading] = useState(true);
  const [testing, setTesting] = useState(false);
  const [advancedExpanded, setAdvancedExpanded] = useState(false);

  const [webhookUrl, setWebhookUrl] = useState(typeof window !== "undefined" ? `${window.location.origin}/api/webhooks/lead` : "/api/webhooks/lead");

  useEffect(() => {
    fetch("/api/v2/settings/webhook-info", { credentials: "include" })
      .then((r) => r.json())
      .then((d) => {
        if (d?.webhookUrl) setWebhookUrl(d.webhookUrl);
        if (d?.webhookSecret && !secret) setSecret(d.webhookSecret);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetchLogs();
    const interval = setInterval(fetchLogs, 15000);
    return () => clearInterval(interval);
  }, []);

  function fetchLogs() {
    fetch("/api/v2/settings/intake-logs", { credentials: "include" })
      .then((r) => r.json())
      .then((d) => { if (d.logs) setIntakeLogs(d.logs.slice(0, 20)); })
      .catch(() => {})
      .finally(() => setLogsLoading(false));
  }

  async function handleRegenerateSecret() {
    setRegenerating(true);
    try {
      const res = await fetch("/api/v2/settings/webhook-secret", { method: "POST", credentials: "include" });
      const d = await res.json();
      if (d.success && d.webhookSecret) {
        setSecret(d.webhookSecret);
        setSecretVisible(true);
        setConfirmRegen(false);
        toast.success(SECRET_REGEN_TOAST);
      } else {
        toast.error(d.error ?? "Failed to regenerate");
      }
    } catch { toast.error("Failed to regenerate"); }
    finally { setRegenerating(false); }
  }

  async function handleConsentToggle(value: boolean) {
    setAssumeConsent(value);
    setConsentSaving(true);
    try {
      const res = await fetch("/api/v2/brokerage", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          importConsentOverride: value,
          assumeConsentForCrmImports: value,
        }),
      });
      const d = await res.json();
      if (d.success) toast.success("Saved");
      else { toast.error(d.error ?? "Failed to save"); setAssumeConsent(!value); }
    } catch { toast.error("Failed to save"); setAssumeConsent(!value); }
    finally { setConsentSaving(false); }
  }

  async function handleImportSourceChange(value: string) {
    setImportConsentSource(value);
    setSourceSaving(true);
    try {
      const res = await fetch("/api/v2/brokerage", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ importConsentSource: value }),
      });
      const d = await res.json();
      if (d.success) toast.success("Saved");
      else toast.error(d.error ?? "Failed to save");
    } catch { toast.error("Failed to save"); }
    finally { setSourceSaving(false); }
  }

  async function handleTestConnection() {
    setTesting(true);
    try {
      const res = await fetch("/api/v2/settings/test-webhook", { method: "POST", credentials: "include" });
      const d = await res.json();
      if (d.success) {
        toast.success("Test lead created successfully");
        setTimeout(fetchLogs, 1000);
      } else {
        toast.error(d.error ?? "Test failed");
      }
    } catch { toast.error("Failed to test connection"); }
    finally { setTesting(false); }
  }

  function copyToClipboard(text: string, label: string) {
    navigator.clipboard.writeText(text);
    toast.success(`${label} copied`);
  }

  const examplePayload = JSON.stringify({
    brokerageId: brokerage.id,
    phone: "+15551234567",
    name: "Jane Doe",
    email: "jane@example.com",
    source: "follow_up_boss",
    sourceDetail: "Zillow lead",
    intent: "buying",
    budget: "400000",
    timeline: "3-6 months",
    area: "Cedar Park, TX",
    financing: "pre-approved",
    propertyAddress: "",
    notes: "Interested in 3-bed homes",
    consentStatus: "opted_in",
    triggerAi: true,
  }, null, 2);

  const statusColors: Record<string, string> = {
    ok: "bg-emerald-50 text-emerald-600",
    duplicate: "bg-amber-50 text-amber-600",
    rejected: "bg-red-50 text-red-600",
    error: "bg-red-50 text-red-600",
  };

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-[15px] font-semibold text-[#111]">{CRM_SECTION_TITLE}</h3>
        <p className="text-xs text-[#999] mt-1">Connect your CRM, website forms, or other lead sources to automatically bring leads, agents, and notes into LeadHandler.</p>
      </div>

      <CrmPickerGrid variant="settings" />

      <div className="border-t border-[#eee] pt-6">
        <div className="flex items-center justify-between mb-4">
          <h4 className="text-[13px] font-semibold text-[#555]">{CRM_INTAKE_SUBHEADING}</h4>
          <a href="/app/settings/webhook" className="text-xs text-blue-600 hover:text-blue-700 font-medium inline-flex items-center gap-1">
            {CRM_SETUP_GUIDE_LABEL} <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>

      <div className="space-y-4">
        <div className="rounded-lg border border-[#eee] overflow-hidden">
          <button
            type="button"
            className="w-full flex items-center justify-between p-4 text-left hover:bg-[#fafafa] transition-colors"
            onClick={() => setAdvancedExpanded(!advancedExpanded)}
          >
            <div className="flex items-center gap-2">
              <Settings2 className="h-3.5 w-3.5 text-[#888]" />
              <div>
                <p className="text-sm font-medium text-[#111]">{ADVANCED_SETUP_TITLE}</p>
                <p className="text-[11px] text-[#999] mt-0.5">{ADVANCED_SETUP_DESC}</p>
              </div>
            </div>
            {advancedExpanded ? <ChevronUp className="h-4 w-4 text-[#999]" /> : <ChevronDown className="h-4 w-4 text-[#999]" />}
          </button>
          <AnimatePresence>
            {advancedExpanded && (
              <motion.div initial={{ height: 0 }} animate={{ height: "auto" }} exit={{ height: 0 }} className="overflow-hidden">
                <div className="border-t border-[#eee] p-4 space-y-4">
                  <div className="space-y-3">
                    <Label className="text-xs font-medium text-[#555]">{LEAD_INTAKE_LINK}</Label>
                    <div className="flex gap-2">
                      <Input value={webhookUrl} readOnly className="flex-1 h-9 text-sm rounded-lg bg-[#fafafa] font-mono text-[12px] cursor-default" />
                      <Button type="button" variant="outline" size="sm" className="shrink-0 h-9 w-9 p-0 rounded-lg" onClick={() => copyToClipboard(webhookUrl, LEAD_INTAKE_LINK)}>
                        <Copy className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                    <p className="text-[11px] text-[#bbb]">Your CRM sends new leads to this link. Include your {SECURE_INTAKE_KEY.toLowerCase()} in the <code className="bg-[#f0f0f0] px-1 rounded text-[10px]">x-leadhandler-secret</code> header.</p>
                  </div>

                  <div className="space-y-3">
                    <Label className="text-xs font-medium text-[#555]">{SECURE_INTAKE_KEY}</Label>
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <Input
                          value={secretVisible ? secret : secret ? "•".repeat(Math.min(secret.length, 36)) : SECRET_NOT_CONFIGURED}
                          readOnly
                          className="flex-1 h-9 text-sm rounded-lg bg-[#fafafa] font-mono text-[12px] cursor-default pr-10"
                        />
                        {secret && (
                          <button
                            type="button"
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#bbb] hover:text-[#666] transition-colors"
                            onClick={() => setSecretVisible(!secretVisible)}
                          >
                            {secretVisible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                          </button>
                        )}
                      </div>
                      <Button type="button" variant="outline" size="sm" className="shrink-0 h-9 w-9 p-0 rounded-lg" onClick={() => { if (secret) copyToClipboard(secret, SECURE_INTAKE_KEY); }}>
                        <Copy className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                    {!confirmRegen ? (
                      <Button variant="outline" size="sm" onClick={() => setConfirmRegen(true)} className="gap-1.5 text-xs rounded-lg h-8 border-[#e2e2e2]">
                        <RefreshCw className="h-3 w-3" /> {REGEN_KEY_LABEL}
                      </Button>
                    ) : (
                      <div className="flex items-center gap-2">
                        <p className="text-xs text-amber-600">This will invalidate the current key. Are you sure?</p>
                        <Button variant="outline" size="sm" onClick={handleRegenerateSecret} disabled={regenerating} className="gap-1 text-xs rounded-lg h-7 border-amber-300 text-amber-600 hover:bg-amber-50">
                          {regenerating ? "Regenerating..." : "Confirm"}
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => setConfirmRegen(false)} className="text-xs h-7 rounded-lg text-[#888]">
                          Cancel
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-4 space-y-4">
          <div>
            <div className="flex items-center gap-1.5 mb-0.5">
              <Shield className="h-3.5 w-3.5 text-amber-600" />
              <Label className="font-medium text-sm text-[#111]">Import consent compliance</Label>
            </div>
            <p className="text-xs text-[#888]">
              TCPA requires prior express consent before texting consumers. Document where your imported-lead consent comes from, then decide whether to allow auto-text for leads with unknown consent.
            </p>
          </div>

          <div className="space-y-1.5">
            <Label className="text-[11px] font-medium text-[#666] uppercase tracking-wide">Import consent source</Label>
            <select
              className="w-full h-9 text-sm rounded-lg border border-[#e0e0e0] bg-white px-3 text-[#111] focus:outline-none focus:ring-2 focus:ring-[#111]/10"
              value={importConsentSource}
              onChange={(e) => handleImportSourceChange(e.target.value)}
              disabled={sourceSaving}
            >
              {IMPORT_CONSENT_SOURCE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
            <p className="text-[11px] text-[#999]">Recorded in your account log. Used as the default for new CRM imports.</p>
          </div>

          <div className="flex items-start justify-between gap-4 pt-2 border-t border-amber-200/60">
            <div>
              <Label className="font-medium text-sm">Allow auto-text for unknown consent</Label>
              <p className="text-xs text-[#888] mt-0.5">
                When ON, leads imported with unknown consent will be texted by the AI based on your attestation above. When OFF, those leads are created but not contacted until consent is captured.
              </p>
              <div className="mt-2 inline-flex items-center gap-1.5 text-[11px] text-amber-700 bg-amber-100/70 px-2 py-1 rounded">
                <AlertTriangle className="h-3 w-3" />
                You are responsible for ensuring you have prior express consent.
              </div>
            </div>
            <Switch checked={assumeConsent} onCheckedChange={handleConsentToggle} disabled={consentSaving} />
          </div>
        </div>

        <div className="rounded-lg border border-[#eee] overflow-hidden">
          <button
            type="button"
            className="w-full flex items-center justify-between p-4 text-left hover:bg-[#fafafa] transition-colors"
            onClick={() => setPayloadExpanded(!payloadExpanded)}
          >
            <div>
              <p className="text-sm font-medium text-[#111]">{EXAMPLE_LEAD_DATA_TITLE}</p>
              <p className="text-[11px] text-[#999] mt-0.5">{EXAMPLE_LEAD_DATA_DESC}</p>
            </div>
            {payloadExpanded ? <ChevronUp className="h-4 w-4 text-[#999]" /> : <ChevronDown className="h-4 w-4 text-[#999]" />}
          </button>
          <AnimatePresence>
            {payloadExpanded && (
              <motion.div initial={{ height: 0 }} animate={{ height: "auto" }} exit={{ height: 0 }} className="overflow-hidden">
                <div className="border-t border-[#eee] p-4">
                  <div className="relative">
                    <pre className="bg-[#f8f8f8] rounded-lg p-4 text-[11px] font-mono text-[#555] overflow-x-auto leading-relaxed">{examplePayload}</pre>
                    <button
                      type="button"
                      className="absolute top-2 right-2 p-1.5 rounded-md bg-white border border-[#e0e0e0] text-[#888] hover:text-[#555] transition-colors"
                      onClick={() => copyToClipboard(examplePayload, `${LEAD_DATA} format`)}
                    >
                      <Copy className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div className="rounded-lg border border-[#eee] p-4">
          <Button
            onClick={handleTestConnection}
            disabled={testing}
            size="sm"
            className="gap-1.5 text-xs rounded-lg h-8 bg-[#111] text-white"
          >
            <Send className="h-3 w-3" />
            {testing ? "Sending test..." : TEST_SEND_BUTTON_LABEL}
          </Button>
          <p className="text-[11px] text-[#bbb] mt-2">{TEST_SEND_DESC}</p>
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between mb-3">
          <div>
            <h4 className="font-semibold text-[#111] text-[14px]">{INTAKE_LOG_TITLE}</h4>
            <p className="text-[11px] text-[#999] mt-0.5">{INTAKE_LOG_SUBTITLE}</p>
          </div>
          <Button variant="ghost" size="sm" onClick={fetchLogs} className="h-11 w-11 sm:h-7 sm:w-7 p-0 text-[#bbb] hover:text-[#666]">
            <RefreshCw className="h-3.5 w-3.5" />
          </Button>
        </div>
        <div className="rounded-lg border border-[#eee] overflow-hidden">
          {logsLoading ? (
            <div className="flex items-center gap-2 py-8 justify-center">
              <div className="w-4 h-4 border-2 border-[#ccc] border-t-[#333] rounded-full animate-spin" />
              <p className="text-sm text-[#888]">Loading...</p>
            </div>
          ) : intakeLogs.length === 0 ? (
            <div className="text-center py-8">
              <Shield className="h-8 w-8 text-[#ddd] mx-auto mb-2" />
              <p className="text-sm text-[#888]">{INTAKE_LOG_EMPTY}</p>
              <p className="text-xs text-[#bbb] mt-1">{INTAKE_LOG_EMPTY_DESC}</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[12px]">
                <thead>
                  <tr className="border-b border-[#eee] bg-[#fafafa]">
                    <th className="text-left px-3 py-2 font-medium text-[#888]">Time</th>
                    <th className="text-left px-3 py-2 font-medium text-[#888]">Source</th>
                    <th className="text-left px-3 py-2 font-medium text-[#888]">Phone</th>
                    <th className="text-left px-3 py-2 font-medium text-[#888]">Status</th>
                    <th className="text-left px-3 py-2 font-medium text-[#888]">{INTAKE_LOG_NOTE_HEADER}</th>
                  </tr>
                </thead>
                <tbody>
                  {intakeLogs.map((log) => (
                    <tr key={log.id} className="border-b border-[#f0f0f0] last:border-b-0 hover:bg-[#fafafa]">
                      <td className="px-3 py-2 text-[#555] whitespace-nowrap">
                        {new Date(log.receivedAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                      </td>
                      <td className="px-3 py-2 text-[#555]">{log.source ?? "—"}</td>
                      <td className="px-3 py-2 text-[#555] font-mono">{log.phone ?? "—"}</td>
                      <td className="px-3 py-2">
                        <span className={cn("px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase", statusColors[log.status] ?? "bg-gray-100 text-[#999]")}>
                          {log.status}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-[#999] max-w-[200px] truncate">{log.errorMessage ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
