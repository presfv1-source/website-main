"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, Loader2, RefreshCw } from "lucide-react";

interface BrokerageRow {
  id: string;
  name: string;
  slug: string | null;
  twilio_from_number: string | null;
  twilio_messaging_service_sid: string | null;
  user_count: number;
  lead_count: number;
  message_count: number;
  created_at: string;
}

interface SurveyResponse {
  success: boolean;
  data?: { brokerages: BrokerageRow[] };
  error?: { message: string };
}

interface ResetParams {
  keepBrokerageId: string;
  twilioSourceBrokerageId: string;
  newName: string;
  newSlug: string;
  detachUserEmail: string;
  deleteBrokerageIds: string[];
}

interface ResetResponse {
  success: boolean;
  data?: {
    keepBrokerageId: string;
    newName: string;
    twilioMoved: { from?: string | null; sid?: string | null };
    counts: Record<string, number>;
  };
  error?: { code?: string; message: string };
}

const PRECONFIGURED: ResetParams = {
  keepBrokerageId: "97b8c045-9b09-4c7a-8656-32a02b54cc50",
  twilioSourceBrokerageId: "02569b41-13b8-43c8-9588-cd26515e3a0f",
  newName: "Preston Realty Group",
  newSlug: "preston-realty-group",
  detachUserEmail: "preston@leadhandler.ai",
  deleteBrokerageIds: [
    "02569b41-13b8-43c8-9588-cd26515e3a0f",
    "45604c30-9492-46c8-ac97-79b3203187ad",
    "1d9091ab-a641-47bf-be00-58b5ba41b376",
  ],
};

export function FactoryResetClient() {
  const [survey, setSurvey] = useState<BrokerageRow[] | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [confirmText, setConfirmText] = useState("");
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<ResetResponse | null>(null);

  const loadSurvey = async () => {
    setLoadErr(null);
    setSurvey(null);
    try {
      const r = await fetch("/api/owner/admin/factory-reset/survey", {
        credentials: "include",
        cache: "no-store",
      });
      const j: SurveyResponse = await r.json();
      if (!j.success || !j.data) {
        throw new Error(j.error?.message ?? "Survey failed");
      }
      setSurvey(j.data.brokerages);
    } catch (e) {
      setLoadErr(e instanceof Error ? e.message : "Survey failed");
    }
  };

  useEffect(() => {
    void loadSurvey();
  }, []);

  const expected = "RESET PRODUCTION";
  const confirmed = confirmText.trim() === expected;

  const handleReset = async () => {
    if (!confirmed) return;
    setRunning(true);
    setResult(null);
    try {
      const r = await fetch("/api/owner/admin/factory-reset", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...PRECONFIGURED,
          confirm: "FACTORY_RESET_PRODUCTION",
        }),
      });
      const j: ResetResponse = await r.json();
      setResult(j);
      if (j.success) {
        setConfirmText("");
        await loadSurvey();
      }
    } catch (e) {
      setResult({
        success: false,
        error: { message: e instanceof Error ? e.message : "Request failed" },
      });
    } finally {
      setRunning(false);
    }
  };

  const keep = survey?.find((b) => b.id === PRECONFIGURED.keepBrokerageId);
  const twilioSource = survey?.find(
    (b) => b.id === PRECONFIGURED.twilioSourceBrokerageId
  );
  const toDelete = survey?.filter((b) =>
    PRECONFIGURED.deleteBrokerageIds.includes(b.id)
  );
  const surveyMismatch = Boolean(
    survey && (!keep || !twilioSource || (toDelete?.length ?? 0) === 0)
  );

  return (
    <div className="min-h-screen bg-gray-50 py-10 px-6">
      <div className="max-w-4xl mx-auto">
        <Link
          href="/app/owner"
          className="inline-flex items-center gap-2 text-sm text-gray-600 hover:text-gray-900 mb-6"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Owner Dashboard
        </Link>

        <div className="flex items-start gap-3 p-4 mb-6 bg-red-50 border border-red-200 rounded-lg">
          <AlertTriangle className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
          <div>
            <h1 className="text-lg font-semibold text-red-900">
              Factory Reset — Production Launch Cleanup
            </h1>
            <p className="text-sm text-red-800 mt-1">
              This is a one-shot operation. It permanently deletes 3
              brokerages and all their data, moves the Twilio number to your
              kept brokerage, and renames it to &ldquo;Preston Realty
              Group&rdquo;. Cannot be undone.
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-semibold text-gray-900">
            Current production state
          </h2>
          <button
            onClick={() => void loadSurvey()}
            className="inline-flex items-center gap-1.5 text-xs text-gray-600 hover:text-gray-900"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>

        {loadErr && (
          <div className="p-3 mb-4 bg-red-50 border border-red-200 rounded text-sm text-red-800">
            {loadErr}
          </div>
        )}

        {!survey && !loadErr && (
          <div className="p-6 bg-white border border-gray-200 rounded text-center text-sm text-gray-500">
            <Loader2 className="w-4 h-4 animate-spin inline mr-2" />
            Loading...
          </div>
        )}

        {survey && (
          <div className="bg-white border border-gray-200 rounded-lg overflow-hidden mb-6">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-xs text-gray-600 uppercase">
                <tr>
                  <th className="px-4 py-2 text-left">Action</th>
                  <th className="px-4 py-2 text-left">Brokerage</th>
                  <th className="px-4 py-2 text-right">Users</th>
                  <th className="px-4 py-2 text-right">Leads</th>
                  <th className="px-4 py-2 text-right">Messages</th>
                  <th className="px-4 py-2 text-left">Twilio #</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {survey.map((b) => {
                  const isKeep = b.id === PRECONFIGURED.keepBrokerageId;
                  const willDelete =
                    PRECONFIGURED.deleteBrokerageIds.includes(b.id);
                  return (
                    <tr
                      key={b.id}
                      className={isKeep ? "bg-green-50" : willDelete ? "bg-red-50" : ""}
                    >
                      <td className="px-4 py-2 font-medium">
                        {isKeep ? (
                          <span className="text-green-800">KEEP →</span>
                        ) : willDelete ? (
                          <span className="text-red-800">DELETE</span>
                        ) : (
                          <span className="text-gray-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-2">
                        <div className="text-gray-900">{b.name}</div>
                        <div className="text-xs text-gray-500 font-mono">
                          {b.id.slice(0, 8)}...
                        </div>
                      </td>
                      <td className="px-4 py-2 text-right text-gray-700">
                        {b.user_count}
                      </td>
                      <td className="px-4 py-2 text-right text-gray-700">
                        {b.lead_count}
                      </td>
                      <td className="px-4 py-2 text-right text-gray-700">
                        {b.message_count}
                      </td>
                      <td className="px-4 py-2 font-mono text-xs text-gray-700">
                        {b.twilio_from_number ?? (
                          <span className="text-gray-400">none</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {survey && (
          <div className="bg-white border border-gray-200 rounded-lg p-5 mb-6">
            <h2 className="text-base font-semibold text-gray-900 mb-3">
              What will happen
            </h2>
            <ol className="list-decimal list-inside space-y-2 text-sm text-gray-700">
              <li>
                Move Twilio number{" "}
                <code className="px-1.5 py-0.5 bg-gray-100 rounded font-mono text-xs">
                  {twilioSource?.twilio_from_number ?? "(none)"}
                </code>{" "}
                from <strong>{twilioSource?.name ?? "?"}</strong> to{" "}
                <strong>{keep?.name ?? "?"}</strong> (keeps the messaging
                service SID already on the destination).
              </li>
              <li>
                Rename <strong>{keep?.name ?? "?"}</strong> →{" "}
                <strong>{PRECONFIGURED.newName}</strong>.
              </li>
              <li>
                Detach{" "}
                <code className="px-1.5 py-0.5 bg-gray-100 rounded font-mono text-xs">
                  {PRECONFIGURED.detachUserEmail}
                </code>{" "}
                from any brokerage (stays as super-admin).
              </li>
              <li>
                Hard-delete the {toDelete?.length ?? 0} other brokerages,
                their users, leads, messages, and all related data.
              </li>
              <li>
                Delete corresponding Clerk user accounts (best-effort) so they
                can&apos;t re-bind.
              </li>
              <li>Write an audit log entry.</li>
            </ol>
          </div>
        )}

        {surveyMismatch && (
          <div className="mb-4 p-3 bg-amber-50 border border-amber-300 rounded text-sm text-amber-900">
            <strong>Heads up:</strong> the brokerages currently in production
            don&apos;t match the hardcoded targets for this reset. The keep
            brokerage, Twilio source, or delete list could not be resolved.
            Running this reset will likely fail or have unintended effects.
            Do not proceed without re-checking the configuration.
          </div>
        )}

        <div className="bg-white border border-red-300 rounded-lg p-5">
          <label className="block text-sm font-medium text-gray-900 mb-2">
            Type{" "}
            <code className="px-1.5 py-0.5 bg-gray-100 rounded font-mono text-xs">
              {expected}
            </code>{" "}
            to confirm
          </label>
          <input
            type="text"
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            disabled={running}
            placeholder={expected}
            className="w-full px-3 py-2 border border-gray-300 rounded text-sm font-mono focus:outline-none focus:ring-2 focus:ring-red-500"
          />
          <button
            onClick={() => void handleReset()}
            disabled={!confirmed || running || !survey || surveyMismatch}
            className="mt-4 w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-red-600 text-white text-sm font-semibold rounded hover:bg-red-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            {running ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Running reset...
              </>
            ) : (
              "Run Factory Reset"
            )}
          </button>
        </div>

        {result && (
          <div
            className={`mt-6 p-4 border rounded-lg ${
              result.success
                ? "bg-green-50 border-green-200"
                : "bg-red-50 border-red-200"
            }`}
          >
            <div
              className={`font-semibold text-sm ${
                result.success ? "text-green-900" : "text-red-900"
              }`}
            >
              {result.success ? "Reset complete" : "Reset failed"}
            </div>
            {result.success && result.data && (
              <div className="mt-2 text-xs text-green-800">
                <div>
                  Renamed to: <strong>{result.data.newName}</strong>
                </div>
                <div>
                  Twilio number moved:{" "}
                  <code className="font-mono">
                    {result.data.twilioMoved.from ?? "(none)"}
                  </code>
                </div>
                <pre className="mt-2 p-2 bg-white border border-green-200 rounded overflow-x-auto">
                  {JSON.stringify(result.data.counts, null, 2)}
                </pre>
              </div>
            )}
            {!result.success && (
              <div className="mt-2 text-xs text-red-800 font-mono">
                {result.error?.message ?? "Unknown error"}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
