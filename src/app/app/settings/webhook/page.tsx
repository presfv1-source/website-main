"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import {
  Copy,
  Eye,
  EyeOff,
  RefreshCw,
  Send,
  ArrowLeft,
  Check,
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  ChevronDown,
  ChevronRight,
  Shield,
  Webhook,
  Code2,
  Zap,
  Mail,
  FileText,
} from "lucide-react";
import {
  LEAD_INTAKE_PAGE_TITLE,
  LEAD_INTAKE_PAGE_DESC,
  CREDENTIALS_SECTION_TITLE,
  SECURE_INTAKE_KEY,
  SECRET_NOT_CONFIGURED,
  REGEN_KEY_LABEL,
  REGEN_KEY_WARNING,
  LEAD_INTAKE_LINK,
  LEAD_DATA,
} from "@/lib/brokerCopy";

interface WebhookInfo {
  webhookUrl: string;
  webhookSecretMasked: string;
  webhookSecret?: string;
  brokerageId: string;
  headerName: string;
  publicIntakeToken: string;
  emailForwardingAddress: string;
  publicFormUrl: string;
  emailIntakeTriggerAi: boolean;
  lastEmailReceivedAt?: string | null;
  lastEmailStatus?: string | null;
  lastWebformReceivedAt?: string | null;
  lastWebformStatus?: string | null;
}

const PRODUCTION_URL = (process.env.NEXT_PUBLIC_APP_URL || "https://leadhandler.ai") + "/api/webhooks/lead";

const EXAMPLE_PAYLOAD_MINIMAL = {
  brokerageId: "YOUR_BROKERAGE_ID",
  phone: "+15551234567",
  name: "Jane Smith",
  source: "zillow",
};

const EXAMPLE_PAYLOAD_FULL = {
  brokerageId: "YOUR_BROKERAGE_ID",
  phone: "+15551234567",
  name: "Jane Smith",
  email: "jane@example.com",
  source: "zillow",
  sourceDetail: "Zillow Premier Agent",
  intent: "buying",
  budget: "$400k-$600k",
  timeline: "3-6 months",
  area: "North Austin",
  financing: "pre-approved",
  propertyAddress: "123 Main St, Austin TX",
  notes: "Interested in 3BR homes near good schools",
  triggerAi: true,
  consentStatus: "opted_in",
  tags: ["hot", "zillow-ppc"],
};

const FIELD_DOCS: { field: string; required: boolean; description: string }[] = [
  { field: "brokerageId", required: true, description: "Your brokerage UUID (shown above)" },
  { field: "phone", required: true, description: "Lead phone in E.164 format (e.g. +15551234567)" },
  { field: "name", required: false, description: "Lead's full name" },
  { field: "email", required: false, description: "Lead's email address" },
  { field: "source", required: false, description: "Lead source (e.g. zillow, realtor, website, referral)" },
  { field: "sourceDetail", required: false, description: "Additional source context" },
  { field: "intent", required: false, description: "buying or selling" },
  { field: "budget", required: false, description: "Budget range as text (e.g. $400k-$600k)" },
  { field: "timeline", required: false, description: "Timeline (e.g. 0-3 months, 3-6 months, 6-12 months)" },
  { field: "area", required: false, description: "Geographic area of interest" },
  { field: "financing", required: false, description: "Financing status (e.g. pre-approved, cash, not started)" },
  { field: "propertyAddress", required: false, description: "Specific property address if applicable" },
  { field: "priceExpectation", required: false, description: "Seller's expected listing price" },
  { field: "motivation", required: false, description: "Seller's motivation to sell" },
  { field: "notes", required: false, description: "Free-text notes about the lead" },
  { field: "tags", required: false, description: "Array of string tags for categorization" },
  { field: "externalLeadId", required: false, description: "Your CRM's lead ID — used for deduplication" },
  { field: "triggerAi", required: false, description: "Set true to start AI qualification SMS immediately" },
  { field: "consentStatus", required: false, description: "opted_in, unknown, or opted_out — controls AI outreach" },
];

export default function WebhookPage() {
  const [info, setInfo] = useState<WebhookInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showSecret, setShowSecret] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [regeneratingToken, setRegeneratingToken] = useState(false);
  const [updatingEmailToggle, setUpdatingEmailToggle] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [showFullPayload, setShowFullPayload] = useState(false);
  const [showFieldDocs, setShowFieldDocs] = useState(false);

  const fetchInfo = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/v2/settings/webhook-info");
      if (!res.ok) throw new Error("Failed to load webhook info");
      const data = await res.json();
      setInfo(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load webhook info");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchInfo();
  }, [fetchInfo]);

  async function handleRegenerate() {
    if (!confirm("Regenerating will invalidate your current secret. Any existing integrations using the old secret will stop working. Continue?")) return;
    setRegenerating(true);
    try {
      const res = await fetch("/api/v2/settings/webhook-secret", { method: "PATCH" });
      if (!res.ok) throw new Error("Failed to regenerate secret");
      const data = await res.json();
      setInfo((prev) =>
        prev
          ? {
              ...prev,
              webhookSecret: data.webhookSecret,
              webhookSecretMasked: "••••••••" + data.webhookSecret.slice(-4),
            }
          : prev
      );
      setShowSecret(true);
      toast.success("New secret generated — copy it now, it won't be shown again after you leave this page.");
    } catch {
      toast.error("Failed to regenerate secret");
    } finally {
      setRegenerating(false);
    }
  }

  async function handleRegeneratePublicToken() {
    if (!confirm("Regenerating this token changes both your forwarding address and public form link. Continue?")) return;
    setRegeneratingToken(true);
    try {
      const res = await fetch("/api/v2/settings/intake-token", { method: "PATCH" });
      if (!res.ok) throw new Error("Failed to regenerate token");
      const data = await res.json();
      setInfo((prev) =>
        prev
          ? {
              ...prev,
              publicIntakeToken: data.publicIntakeToken,
              emailForwardingAddress: data.emailForwardingAddress,
              publicFormUrl: data.publicFormUrl,
            }
          : prev
      );
      toast.success("Lead intake token regenerated");
    } catch {
      toast.error("Failed to regenerate lead intake token");
    } finally {
      setRegeneratingToken(false);
    }
  }

  async function handleEmailToggle(next: boolean) {
    setUpdatingEmailToggle(true);
    try {
      const res = await fetch("/api/v2/settings/email-intake", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ emailIntakeTriggerAi: next }),
      });
      if (!res.ok) throw new Error("Failed to update email intake");
      setInfo((prev) => (prev ? { ...prev, emailIntakeTriggerAi: next } : prev));
      toast.success(next ? "Email AI follow-up enabled" : "Email AI follow-up paused");
    } catch {
      toast.error("Failed to update email intake");
    } finally {
      setUpdatingEmailToggle(false);
    }
  }

  async function handleTest() {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await fetch("/api/v2/settings/test-webhook", { method: "POST" });
      const data = await res.json();
      if (data.success) {
        setTestResult({ success: true, message: `Test lead created successfully${data.leadId ? ` (ID: ${data.leadId.slice(0, 8)}…)` : ""}` });
        toast.success("Test lead delivered successfully");
      } else {
        setTestResult({ success: false, message: data.error || "Webhook test failed — check your secret and try again" });
        toast.error(data.error || "Webhook test failed");
      }
    } catch {
      setTestResult({ success: false, message: "Could not reach the test endpoint" });
      toast.error("Failed to reach test endpoint");
    } finally {
      setTesting(false);
    }
  }

  function copyToClipboard(text: string, field: string) {
    navigator.clipboard.writeText(text);
    setCopiedField(field);
    toast.success("Copied to clipboard");
    setTimeout(() => setCopiedField(null), 2000);
  }

  function CopyBtn({ text, field, label }: { text: string; field: string; label?: string }) {
    const isCopied = copiedField === field;
    return (
      <button
        type="button"
        onClick={() => copyToClipboard(text, field)}
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-gray-500 hover:text-gray-900 hover:bg-gray-100 transition-colors shrink-0"
      >
        {isCopied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
        {label && <span>{isCopied ? "Copied" : label}</span>}
      </button>
    );
  }

  function lastReceivedCopy(receivedAt?: string | null, status?: string | null) {
    if (!receivedAt) return "No leads received yet";
    const date = new Date(receivedAt);
    const stamp = Number.isNaN(date.getTime())
      ? "Recently"
      : date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    return `${stamp}${status ? ` - ${status}` : ""}`;
  }

  if (loading) {
    return (
      <div className="max-w-3xl mx-auto py-10 px-4 space-y-6">
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-9 w-72" />
        <Skeleton className="h-5 w-96" />
        <div className="space-y-4 mt-8">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-32 w-full rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !info) {
    return (
      <div className="max-w-3xl mx-auto py-10 px-4 space-y-6">
        <Link href="/app/settings" className="inline-flex items-center gap-1.5 text-sm text-gray-400 hover:text-gray-700 transition-colors">
          <ArrowLeft className="h-3.5 w-3.5" /> Settings
        </Link>
        <div className="rounded-xl border border-red-200 bg-red-50/50 p-8 text-center">
          <AlertTriangle className="h-8 w-8 text-red-400 mx-auto mb-3" />
          <p className="text-red-700 font-medium">{error || "Failed to load webhook info"}</p>
          <Button variant="outline" className="mt-4" onClick={fetchInfo}>
            Try Again
          </Button>
        </div>
      </div>
    );
  }

  const brokerageIdForPayload = info.brokerageId;
  const minimalPayload = JSON.stringify({ ...EXAMPLE_PAYLOAD_MINIMAL, brokerageId: brokerageIdForPayload }, null, 2);
  const fullPayload = JSON.stringify({ ...EXAMPLE_PAYLOAD_FULL, brokerageId: brokerageIdForPayload }, null, 2);

  const curlExample = `curl -X POST ${PRODUCTION_URL} \\
  -H "Content-Type: application/json" \\
  -H "x-leadhandler-secret: YOUR_SECRET" \\
  -d '${JSON.stringify({ ...EXAMPLE_PAYLOAD_MINIMAL, brokerageId: brokerageIdForPayload })}'`;

  return (
    <div className="max-w-3xl mx-auto py-8 px-4 pb-20">
      <Link href="/app/settings" className="inline-flex items-center gap-1.5 text-sm text-gray-400 hover:text-gray-700 transition-colors">
        <ArrowLeft className="h-3.5 w-3.5" /> Settings
      </Link>

      <div className="mt-4 mb-8">
        <div className="flex items-center gap-3 mb-2">
          <div className="w-10 h-10 rounded-xl bg-blue-50 flex items-center justify-center">
            <Webhook className="h-5 w-5 text-blue-600" />
          </div>
          <div>
            <h1 className="text-[22px] font-display font-semibold tracking-tight text-[#111111]">{LEAD_INTAKE_PAGE_TITLE}</h1>
            <p className="text-[13px] text-[#999] font-sans mt-1">{LEAD_INTAKE_PAGE_DESC}</p>
          </div>
        </div>
      </div>

      <div className="space-y-5">
        <section className="rounded-xl border border-gray-200 bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-100 bg-gray-50/50">
            <div className="flex items-center gap-2">
              <Zap className="h-4 w-4 text-amber-500" />
              <h2 className="text-sm font-semibold text-gray-900">{CREDENTIALS_SECTION_TITLE}</h2>
            </div>
            <p className="text-xs text-gray-500 mt-0.5">Use these values to configure your integration</p>
          </div>

          <div className="divide-y divide-gray-100">
            <div className="px-5 py-4">
              <label className="text-xs font-medium text-gray-500 uppercase tracking-wider">{LEAD_INTAKE_LINK}</label>
              <div className="flex items-center gap-2 mt-1.5">
                <div className="flex-1 flex items-center bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 font-mono text-sm text-gray-800 overflow-x-auto">
                  <span className="whitespace-nowrap">{PRODUCTION_URL}</span>
                </div>
                <CopyBtn text={PRODUCTION_URL} field="url" label="Copy" />
              </div>
              <p className="text-xs text-gray-400 mt-1.5">POST your {LEAD_DATA.toLowerCase()} as a request to this link.</p>
            </div>

            <div className="px-5 py-4">
              <label className="text-xs font-medium text-gray-500 uppercase tracking-wider">Brokerage ID</label>
              <div className="flex items-center gap-2 mt-1.5">
                <div className="flex-1 flex items-center bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 font-mono text-sm text-gray-800">
                  <span className="whitespace-nowrap">{info.brokerageId}</span>
                </div>
                <CopyBtn text={info.brokerageId} field="brokerageId" label="Copy" />
              </div>
              <p className="text-xs text-gray-400 mt-1.5">Include this as the <code className="bg-gray-100 px-1 py-0.5 rounded text-[11px]">brokerageId</code> field in every request.</p>
            </div>

            <div className="px-5 py-4">
              <label className="text-xs font-medium text-gray-500 uppercase tracking-wider">{SECURE_INTAKE_KEY}</label>
              <div className="flex items-center gap-2 mt-1.5">
                <div className="flex-1 flex items-center bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 font-mono text-sm text-gray-800">
                  <span className="whitespace-nowrap">
                    {showSecret && info.webhookSecret ? info.webhookSecret : info.webhookSecretMasked || SECRET_NOT_CONFIGURED}
                  </span>
                </div>
                {(info.webhookSecret || info.webhookSecretMasked) && (
                  <>
                    <CopyBtn
                      text={info.webhookSecret || info.webhookSecretMasked}
                      field="secret"
                      label="Copy"
                    />
                    <button
                      type="button"
                      onClick={() => setShowSecret(!showSecret)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-gray-500 hover:text-gray-900 hover:bg-gray-100 transition-colors shrink-0"
                    >
                      {showSecret ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      <span>{showSecret ? "Hide" : "Reveal"}</span>
                    </button>
                  </>
                )}
              </div>
              <div className="flex items-center gap-3 mt-2.5">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleRegenerate}
                  disabled={regenerating}
                  className="text-xs h-8"
                >
                  <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${regenerating ? "animate-spin" : ""}`} />
                  {regenerating ? "Regenerating…" : REGEN_KEY_LABEL}
                </Button>
                <span className="text-xs text-gray-400">{REGEN_KEY_WARNING}</span>
              </div>
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-gray-200 bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-100 bg-gray-50/50">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Mail className="h-4 w-4 text-blue-600" />
                <h2 className="text-sm font-semibold text-gray-900">Email Forwarding Address</h2>
              </div>
              <span className="text-xs text-gray-400">{lastReceivedCopy(info.lastEmailReceivedAt, info.lastEmailStatus)}</span>
            </div>
            <p className="text-xs text-gray-500 mt-0.5">Forward your Zillow, Realtor.com, or Homes.com lead alerts here.</p>
          </div>
          <div className="px-5 py-4 space-y-4">
            <div>
              <label className="text-xs font-medium text-gray-500 uppercase tracking-wider">Forwarding address</label>
              <div className="flex items-center gap-2 mt-1.5">
                <div className="flex-1 flex items-center bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 font-mono text-sm text-gray-800 overflow-x-auto">
                  <span className="whitespace-nowrap">{info.emailForwardingAddress}</span>
                </div>
                <CopyBtn text={info.emailForwardingAddress} field="emailForwardingAddress" label="Copy" />
              </div>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-lg border border-gray-100 bg-gray-50 px-3 py-3">
              <div>
                <p className="text-sm font-medium text-gray-900">AI texting for forwarded leads</p>
                <p className="text-xs text-gray-500">Email leads still need valid texting permission before any first text sends.</p>
              </div>
              <label className="inline-flex items-center gap-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={info.emailIntakeTriggerAi}
                  disabled={updatingEmailToggle}
                  onChange={(e) => handleEmailToggle(e.target.checked)}
                  className="h-4 w-4 rounded border-gray-300"
                />
                Enabled
              </label>
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-gray-200 bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-100 bg-gray-50/50">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-slate-600" />
                <h2 className="text-sm font-semibold text-gray-900">Public Lead Form</h2>
              </div>
              <span className="text-xs text-gray-400">{lastReceivedCopy(info.lastWebformReceivedAt, info.lastWebformStatus)}</span>
            </div>
            <p className="text-xs text-gray-500 mt-0.5">Use this form anywhere you need a simple lead capture path with text-message consent.</p>
          </div>
          <div className="px-5 py-4 space-y-4">
            <div>
              <label className="text-xs font-medium text-gray-500 uppercase tracking-wider">Public form link</label>
              <div className="flex items-center gap-2 mt-1.5">
                <div className="flex-1 flex items-center bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 font-mono text-sm text-gray-800 overflow-x-auto">
                  <span className="whitespace-nowrap">{info.publicFormUrl}</span>
                </div>
                <CopyBtn text={info.publicFormUrl} field="publicFormUrl" label="Copy" />
                <Link
                  href={info.publicFormUrl}
                  target="_blank"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-gray-500 hover:text-gray-900 hover:bg-gray-100 transition-colors shrink-0"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Open
                </Link>
              </div>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-lg border border-amber-100 bg-amber-50 px-3 py-3">
              <p className="text-xs text-amber-800">
                Regenerating changes the forwarding address and public form link. Existing copies of the old address/link stop working.
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={handleRegeneratePublicToken}
                disabled={regeneratingToken}
                className="text-xs h-8 bg-white"
              >
                <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${regeneratingToken ? "animate-spin" : ""}`} />
                {regeneratingToken ? "Regenerating..." : "Regenerate token"}
              </Button>
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-gray-200 bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-100 bg-gray-50/50">
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-emerald-500" />
              <h2 className="text-sm font-semibold text-gray-900">Authentication</h2>
            </div>
          </div>
          <div className="px-5 py-4">
            <p className="text-sm text-gray-600 mb-3">
              Every request must include your {SECURE_INTAKE_KEY.toLowerCase()} in the header:
            </p>
            <div className="relative">
              <pre className="bg-[#0f172a] text-gray-100 font-mono text-sm rounded-lg p-4 overflow-x-auto leading-relaxed">
                <code>
                  <span className="text-sky-400">x-leadhandler-secret</span>
                  <span className="text-gray-500">: </span>
                  <span className="text-emerald-400">{"<your-secure-intake-key>"}</span>
                </code>
              </pre>
              <CopyBtn text="x-leadhandler-secret: <your-secure-intake-key>" field="header" />
            </div>
            <p className="text-xs text-gray-400 mt-2">
              Requests without a valid key will receive a <code className="bg-gray-100 px-1 py-0.5 rounded text-[11px]">401 Unauthorized</code> response.
            </p>
          </div>
        </section>

        <section className="rounded-xl border border-gray-200 bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-100 bg-gray-50/50 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Code2 className="h-4 w-4 text-violet-500" />
              <h2 className="text-sm font-semibold text-gray-900">Example {LEAD_DATA}</h2>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setShowFullPayload(false)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${!showFullPayload ? "bg-gray-200 text-gray-900" : "text-gray-500 hover:text-gray-700"}`}
              >
                Minimal
              </button>
              <button
                type="button"
                onClick={() => setShowFullPayload(true)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${showFullPayload ? "bg-gray-200 text-gray-900" : "text-gray-500 hover:text-gray-700"}`}
              >
                Full
              </button>
            </div>
          </div>
          <div className="px-5 py-4">
            <div className="relative group">
              <pre className="bg-[#0f172a] text-gray-100 font-mono text-[13px] rounded-lg p-4 overflow-x-auto leading-relaxed">
                <code>{showFullPayload ? fullPayload : minimalPayload}</code>
              </pre>
              <div className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity">
                <CopyBtn text={showFullPayload ? fullPayload : minimalPayload} field="payload" label="Copy" />
              </div>
            </div>
            <p className="text-xs text-gray-500 mt-3">
              Only <code className="bg-gray-100 px-1 py-0.5 rounded text-[11px]">brokerageId</code> and <code className="bg-gray-100 px-1 py-0.5 rounded text-[11px]">phone</code> are required.
              {" "}Set <code className="bg-gray-100 px-1 py-0.5 rounded text-[11px]">triggerAi: true</code> to start AI qualification immediately.
            </p>
          </div>
        </section>

        <section className="rounded-xl border border-gray-200 bg-white overflow-hidden">
          <button
            type="button"
            onClick={() => setShowFieldDocs(!showFieldDocs)}
            className="w-full px-5 py-4 flex items-center justify-between hover:bg-gray-50/50 transition-colors"
          >
            <div className="flex items-center gap-2">
              <ExternalLink className="h-4 w-4 text-gray-400" />
              <h2 className="text-sm font-semibold text-gray-900">Field Reference</h2>
              <span className="text-xs text-gray-400 ml-1">{FIELD_DOCS.length} fields</span>
            </div>
            {showFieldDocs ? <ChevronDown className="h-4 w-4 text-gray-400" /> : <ChevronRight className="h-4 w-4 text-gray-400" />}
          </button>
          {showFieldDocs && (
            <div className="border-t border-gray-100">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-gray-100 bg-gray-50/30">
                      <th className="text-left px-5 py-2.5 text-xs font-medium text-gray-500 uppercase tracking-wider">Field</th>
                      <th className="text-left px-3 py-2.5 text-xs font-medium text-gray-500 uppercase tracking-wider w-20">Required</th>
                      <th className="text-left px-5 py-2.5 text-xs font-medium text-gray-500 uppercase tracking-wider">Description</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {FIELD_DOCS.map((f) => (
                      <tr key={f.field} className="hover:bg-gray-50/50">
                        <td className="px-5 py-2 font-mono text-xs text-gray-800">{f.field}</td>
                        <td className="px-3 py-2">
                          {f.required ? (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-red-50 text-red-600 uppercase">Required</span>
                          ) : (
                            <span className="text-[10px] text-gray-400 uppercase">Optional</span>
                          )}
                        </td>
                        <td className="px-5 py-2 text-xs text-gray-600">{f.description}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>

        <section className="rounded-xl border border-gray-200 bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-100 bg-gray-50/50">
            <div className="flex items-center gap-2">
              <Code2 className="h-4 w-4 text-orange-500" />
              <h2 className="text-sm font-semibold text-gray-900">cURL Example</h2>
            </div>
          </div>
          <div className="px-5 py-4">
            <div className="relative group">
              <pre className="bg-[#0f172a] text-gray-100 font-mono text-[13px] rounded-lg p-4 overflow-x-auto leading-relaxed whitespace-pre-wrap">
                <code>{curlExample}</code>
              </pre>
              <div className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity">
                <CopyBtn text={curlExample} field="curl" label="Copy" />
              </div>
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-blue-200 bg-blue-50/30 overflow-hidden">
          <div className="px-5 py-4 border-b border-blue-100">
            <div className="flex items-center gap-2">
              <Send className="h-4 w-4 text-blue-600" />
              <h2 className="text-sm font-semibold text-gray-900">Test Connection</h2>
            </div>
            <p className="text-xs text-gray-500 mt-0.5">
              Send a test lead through your webhook to verify everything works end-to-end.
            </p>
          </div>
          <div className="px-5 py-4">
            <Button
              onClick={handleTest}
              disabled={testing}
              className="bg-blue-600 hover:bg-blue-700 text-white"
            >
              <Send className={`h-4 w-4 mr-2 ${testing ? "animate-pulse" : ""}`} />
              {testing ? "Sending Test Lead…" : "Send Test Lead"}
            </Button>

            {testResult && (
              <div className={`mt-3 flex items-start gap-2 rounded-lg px-3 py-2.5 text-sm ${testResult.success ? "bg-emerald-50 text-emerald-800 border border-emerald-200" : "bg-red-50 text-red-800 border border-red-200"}`}>
                {testResult.success ? <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" /> : <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />}
                <span>{testResult.message}</span>
              </div>
            )}

            <p className="text-xs text-gray-400 mt-3">
              This creates a test lead named &quot;Test Lead (Webhook Test)&quot; in your leads list. AI outreach is not triggered for test leads.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
