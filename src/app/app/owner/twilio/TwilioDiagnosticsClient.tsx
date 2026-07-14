"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, XCircle, Loader2, Send, Phone, RefreshCw, Pencil, Check, X } from "lucide-react";

interface TwilioNumber {
  phoneNumber: string;
  sid: string;
  friendlyName: string;
  smsUrl: string | null;
  voiceUrl: string | null;
  statusCallback: string | null;
}

interface MessagingService {
  sid: string;
  friendlyName: string;
  inboundRequestUrl: string | null;
  statusCallback: string | null;
  useCase: string | null;
  usAppToPersonRegistered: boolean | null;
  phoneNumberCount: number | null;
}

interface BrokerageRow {
  id: string;
  name: string;
  twilioFromNumber: string | null;
  twilioMessagingServiceSid: string | null;
}

interface DebugData {
  brokerages?: BrokerageRow[];
  sidInfo: {
    present: boolean;
    length: number;
    startsWithAC: boolean;
    prefix: string;
    suffix: string;
    hasWhitespace: boolean;
  };
  tokenInfo: {
    present: boolean;
    length: number;
    hasWhitespace: boolean;
  };
  liveCheck: {
    attempted: boolean;
    ok?: boolean;
    code?: number;
    status?: number;
    message?: string;
    accountSid?: string;
    accountFriendlyName?: string;
    accountStatus?: string;
    accountType?: string;
    numbersInAccount?: TwilioNumber[];
    numbersError?: string;
    messagingServices?: MessagingService[];
    messagingServicesError?: string;
    envMessagingServiceSid?: string | null;
  };
}

export function TwilioDiagnosticsClient() {
  const [data, setData] = useState<DebugData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [testTo, setTestTo] = useState("");
  const [testFrom, setTestFrom] = useState("");
  const [testBody, setTestBody] = useState("LeadHandler diagnostic SMS — please ignore.");
  const [sending, setSending] = useState(false);
  const [lastResult, setLastResult] = useState<{ ok: boolean; sid?: string; error?: string } | null>(null);

  async function load(showSpinner = true) {
    if (showSpinner) setLoading(true);
    else setRefreshing(true);
    try {
      const res = await fetch("/api/owner/twilio-debug", { credentials: "include" });
      const json = await res.json();
      setData(json);
    } catch (err) {
      toast.error("Failed to load Twilio diagnostics");
      console.error(err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    load(true);
  }, []);

  async function sendTest(e: React.FormEvent) {
    e.preventDefault();
    if (!testTo.trim()) {
      toast.error("Recipient number required");
      return;
    }
    setSending(true);
    setLastResult(null);
    try {
      const res = await fetch("/api/owner/twilio-debug/test-send", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          to: testTo.trim(),
          from: testFrom.trim() || undefined,
          body: testBody.trim() || "LeadHandler diagnostic SMS",
        }),
      });
      const json = await res.json();
      if (res.ok && json.ok) {
        setLastResult({ ok: true, sid: json.sid });
        toast.success(`SMS queued (SID: ${json.sid})`);
      } else {
        setLastResult({ ok: false, error: json.error ?? `HTTP ${res.status}` });
        toast.error(json.error ?? "Send failed");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setLastResult({ ok: false, error: msg });
      toast.error(msg);
    } finally {
      setSending(false);
    }
  }

  if (loading) {
    return (
      <div className="rounded-2xl border border-gray-200 bg-white p-8 text-center text-gray-500">
        <Loader2 className="h-5 w-5 animate-spin inline-block mr-2" /> Loading diagnostics…
      </div>
    );
  }

  if (!data) {
    return <div className="text-red-600">Failed to load diagnostics.</div>;
  }

  const live = data.liveCheck;

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-gray-200 bg-white p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">Credentials</h2>
          <button
            type="button"
            onClick={() => load(false)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 text-xs text-gray-500 hover:text-gray-900 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
          <Row
            label="Account SID present"
            ok={data.sidInfo.present && data.sidInfo.startsWithAC && !data.sidInfo.hasWhitespace}
            value={
              data.sidInfo.present
                ? `${data.sidInfo.prefix}…${data.sidInfo.suffix} (len ${data.sidInfo.length})`
                : "missing"
            }
          />
          <Row
            label="Auth Token present"
            ok={data.tokenInfo.present && !data.tokenInfo.hasWhitespace}
            value={data.tokenInfo.present ? `length ${data.tokenInfo.length}` : "missing"}
          />
          <Row
            label="Live API check"
            ok={!!live.ok}
            value={
              live.ok
                ? `${live.accountFriendlyName} · ${live.accountStatus} · ${live.accountType}`
                : live.attempted
                  ? `${live.code ?? "?"} ${live.message ?? "failed"}`
                  : "not attempted"
            }
          />
        </div>
      </div>

      <div className="rounded-2xl border border-gray-200 bg-white p-5">
        <h2 className="text-lg font-semibold mb-1">
          Messaging Services ({live.messagingServices?.length ?? 0})
        </h2>
        <p className="text-sm text-gray-500 mb-4">
          Env <code className="px-1 bg-gray-100 rounded">TWILIO_MESSAGING_SERVICE_SID</code>:{" "}
          {live.envMessagingServiceSid ? (
            <span className="font-mono text-xs">{live.envMessagingServiceSid}</span>
          ) : (
            <span className="text-amber-700">unset (per-brokerage SID required)</span>
          )}
        </p>
        {live.messagingServicesError ? (
          <div className="text-sm text-red-600">{live.messagingServicesError}</div>
        ) : !live.messagingServices || live.messagingServices.length === 0 ? (
          <div className="text-sm text-gray-500">No messaging services found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-gray-500 border-b border-gray-200">
                  <th className="py-2 pr-4">Friendly name</th>
                  <th className="py-2 pr-4">SID</th>
                  <th className="py-2 pr-4">Inbound URL</th>
                  <th className="py-2 pr-4">Status callback</th>
                  <th className="py-2 pr-4">Use case</th>
                  <th className="py-2 pr-4">A2P</th>
                  <th className="py-2 pr-4"># Numbers</th>
                </tr>
              </thead>
              <tbody>
                {live.messagingServices.map((s) => (
                  <tr key={s.sid} className="border-b border-gray-100 last:border-0 align-top">
                    <td className="py-2 pr-4">{s.friendlyName}</td>
                    <td className="py-2 pr-4 font-mono text-xs">{s.sid}</td>
                    <td className="py-2 pr-4 font-mono text-xs break-all">{s.inboundRequestUrl ?? "—"}</td>
                    <td className="py-2 pr-4 font-mono text-xs break-all">{s.statusCallback ?? "—"}</td>
                    <td className="py-2 pr-4">{s.useCase ?? "—"}</td>
                    <td className="py-2 pr-4">
                      {s.usAppToPersonRegistered ? (
                        <span className="text-green-700">registered</span>
                      ) : (
                        <span className="text-amber-700">pending</span>
                      )}
                    </td>
                    <td className="py-2 pr-4">{s.phoneNumberCount ?? "?"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-gray-200 bg-white p-5">
        <h2 className="text-lg font-semibold mb-1">
          Per-brokerage configuration ({data.brokerages?.length ?? 0})
        </h2>
        <p className="text-sm text-gray-500 mb-4">
          Each brokerage&apos;s configured Twilio Messaging Service SID and From number. Brokerages with their own MG SID
          send via that Messaging Service; otherwise they fall back to the platform-wide{" "}
          <code className="px-1 bg-gray-100 rounded">TWILIO_MESSAGING_SERVICE_SID</code> or their From number.
          Super-admins can edit a brokerage&apos;s Messaging Service SID inline without impersonating.
        </p>
        {!data.brokerages || data.brokerages.length === 0 ? (
          <div className="text-sm text-gray-500">No brokerages found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-gray-500 border-b border-gray-200">
                  <th className="py-2 pr-4">Brokerage</th>
                  <th className="py-2 pr-4">Messaging Service SID</th>
                  <th className="py-2 pr-4">From number</th>
                  <th className="py-2 pr-4">Effective send path</th>
                </tr>
              </thead>
              <tbody>
                {data.brokerages.map((b) => {
                  const ownSid = b.twilioMessagingServiceSid?.trim() || null;
                  const fromNumber = b.twilioFromNumber?.trim() || null;
                  const hasOwnSid = !!ownSid;
                  const hasEnvSid = !!live.envMessagingServiceSid;
                  const path = hasOwnSid
                    ? "Own MG SID"
                    : hasEnvSid
                      ? "Env MG SID (fallback)"
                      : fromNumber
                        ? "From number (long code)"
                        : "Not configured";
                  const pathColor = hasOwnSid
                    ? "text-green-700"
                    : hasEnvSid
                      ? "text-blue-700"
                      : fromNumber
                        ? "text-amber-700"
                        : "text-red-700";
                  return (
                    <BrokerageRow
                      key={b.id}
                      brokerage={b}
                      ownSid={ownSid}
                      fromNumber={fromNumber}
                      path={path}
                      pathColor={pathColor}
                      onUpdated={(newSid) => {
                        setData((prev) => {
                          if (!prev) return prev;
                          return {
                            ...prev,
                            brokerages: prev.brokerages?.map((row) =>
                              row.id === b.id ? { ...row, twilioMessagingServiceSid: newSid } : row
                            ),
                          };
                        });
                      }}
                    />
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-gray-200 bg-white p-5">
        <h2 className="text-lg font-semibold mb-4">Numbers in Twilio account ({live.numbersInAccount?.length ?? 0})</h2>
        {live.numbersError ? (
          <div className="text-sm text-red-600">{live.numbersError}</div>
        ) : !live.numbersInAccount || live.numbersInAccount.length === 0 ? (
          <div className="text-sm text-gray-500">No numbers found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-gray-500 border-b border-gray-200">
                  <th className="py-2 pr-4">Phone</th>
                  <th className="py-2 pr-4">Friendly name</th>
                  <th className="py-2 pr-4">SMS URL</th>
                  <th className="py-2 pr-4">Status callback</th>
                  <th className="py-2 pr-4">SID</th>
                </tr>
              </thead>
              <tbody>
                {live.numbersInAccount.map((n) => (
                  <tr key={n.sid} className="border-b border-gray-100 last:border-0 align-top">
                    <td className="py-2 pr-4 font-mono">{n.phoneNumber}</td>
                    <td className="py-2 pr-4">{n.friendlyName}</td>
                    <td className="py-2 pr-4 font-mono text-xs break-all">{n.smsUrl ?? "—"}</td>
                    <td className="py-2 pr-4 font-mono text-xs break-all">{n.statusCallback ?? "—"}</td>
                    <td className="py-2 pr-4 font-mono text-xs">{n.sid}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-gray-200 bg-white p-5">
        <h2 className="text-lg font-semibold mb-1 flex items-center gap-2">
          <Send className="h-4 w-4" /> Send test SMS
        </h2>
        <p className="text-sm text-gray-500 mb-4">
          Sends from the platform Twilio account. Uses <code className="px-1 bg-gray-100 rounded">TWILIO_MESSAGING_SERVICE_SID</code> if set,
          otherwise the From number you provide (or <code className="px-1 bg-gray-100 rounded">TWILIO_FROM_NUMBER</code>).
        </p>
        <form onSubmit={sendTest} className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="block">
              <span className="block text-xs font-medium text-gray-600 mb-1">To (E.164)</span>
              <input
                type="tel"
                required
                value={testTo}
                onChange={(e) => setTestTo(e.target.value)}
                placeholder="+18327803970"
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </label>
            <label className="block">
              <span className="block text-xs font-medium text-gray-600 mb-1">From (optional, E.164)</span>
              <input
                type="tel"
                value={testFrom}
                onChange={(e) => setTestFrom(e.target.value)}
                placeholder="defaults to MSG SID / TWILIO_FROM_NUMBER"
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </label>
          </div>
          <label className="block">
            <span className="block text-xs font-medium text-gray-600 mb-1">Body</span>
            <textarea
              value={testBody}
              onChange={(e) => setTestBody(e.target.value)}
              rows={3}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </label>
          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={sending}
              className="inline-flex items-center gap-2 rounded-lg bg-[#111] px-4 py-2 text-sm font-medium text-white hover:bg-[#333] disabled:opacity-50"
            >
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Phone className="h-4 w-4" />}
              {sending ? "Sending…" : "Send test"}
            </button>
            {lastResult ? (
              <span className={`text-sm ${lastResult.ok ? "text-green-700" : "text-red-700"}`}>
                {lastResult.ok ? `Queued · SID ${lastResult.sid}` : lastResult.error}
              </span>
            ) : null}
          </div>
        </form>
      </div>
    </div>
  );
}

function BrokerageRow({
  brokerage,
  ownSid,
  fromNumber,
  path,
  pathColor,
  onUpdated,
}: {
  brokerage: BrokerageRow;
  ownSid: string | null;
  fromNumber: string | null;
  path: string;
  pathColor: string;
  onUpdated: (newSid: string | null) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [editValue, setEditValue] = useState(ownSid ?? "");
  const [saving, setSaving] = useState(false);

  const MG_SID_RE = /^MG[a-f0-9]{32}$/i;
  const trimmedEdit = editValue.trim();
  const isSidValid = trimmedEdit === "" || MG_SID_RE.test(trimmedEdit);

  async function handleSave() {
    if (!isSidValid) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/owner/brokerages/${brokerage.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ twilioMessagingServiceSid: editValue.trim() || null }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        const updated = json.data?.twilioMessagingServiceSid ?? null;
        onUpdated(updated);
        setEditing(false);
        toast.success(`Messaging Service SID updated for ${brokerage.name}`);
      } else {
        toast.error(json.error?.message ?? "Failed to update SID");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update SID");
    } finally {
      setSaving(false);
    }
  }

  function handleCancel() {
    setEditValue(ownSid ?? "");
    setEditing(false);
  }

  return (
    <tr className="border-b border-gray-100 last:border-0 align-top group">
      <td className="py-2 pr-4">{brokerage.name}</td>
      <td className="py-2 pr-4 font-mono text-xs">
        {editing ? (
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-1">
              <input
                type="text"
                value={editValue}
                onChange={(e) => setEditValue(e.target.value)}
                placeholder="MGxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                className={`w-64 rounded border px-2 py-1 text-xs font-mono focus:outline-none focus:ring-1 ${
                  isSidValid
                    ? "border-gray-300 focus:ring-blue-500"
                    : "border-red-400 focus:ring-red-400"
                }`}
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleSave();
                  if (e.key === "Escape") handleCancel();
                }}
              />
              <button
                type="button"
                onClick={handleSave}
                disabled={saving || !isSidValid}
                className="p-1 rounded text-green-600 hover:bg-green-50 disabled:opacity-50 disabled:cursor-not-allowed"
                title={isSidValid ? "Save" : "Invalid SID format"}
              >
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={handleCancel}
                disabled={saving}
                className="p-1 rounded text-gray-400 hover:bg-gray-100"
                title="Cancel"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            {!isSidValid && (
              <p className="text-[10px] text-red-500 leading-tight">
                Must be MG followed by 32 hex characters
              </p>
            )}
          </div>
        ) : (
          <div className="flex items-center gap-1">
            <span>{ownSid ?? <span className="text-gray-400">—</span>}</span>
            <button
              type="button"
              onClick={() => { setEditValue(ownSid ?? ""); setEditing(true); }}
              className="p-0.5 rounded text-gray-300 hover:text-blue-600 opacity-0 group-hover:opacity-100 transition-opacity ml-1"
              title="Edit Messaging Service SID"
            >
              <Pencil className="h-3 w-3" />
            </button>
          </div>
        )}
      </td>
      <td className="py-2 pr-4 font-mono text-xs">
        {fromNumber ?? <span className="text-gray-400">—</span>}
      </td>
      <td className={`py-2 pr-4 ${pathColor}`}>{path}</td>
    </tr>
  );
}

function Row({ label, ok, value }: { label: string; ok: boolean; value: string }) {
  return (
    <div className="flex items-start gap-3 rounded-lg border border-gray-100 bg-gray-50/40 px-3 py-2.5">
      {ok ? (
        <CheckCircle2 className="h-4 w-4 mt-0.5 text-green-600 shrink-0" />
      ) : (
        <XCircle className="h-4 w-4 mt-0.5 text-red-600 shrink-0" />
      )}
      <div className="min-w-0">
        <div className="text-xs uppercase tracking-wide text-gray-500">{label}</div>
        <div className="text-sm text-gray-900 truncate">{value}</div>
      </div>
    </div>
  );
}
