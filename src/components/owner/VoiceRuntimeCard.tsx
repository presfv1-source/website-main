"use client";

import { useEffect, useState } from "react";
import { CheckCircle, Circle, Loader2, PhoneCall } from "lucide-react";

interface RuntimeStatus {
  active: "retell" | "openai_realtime";
  retell: { configured: boolean };
  realtime: {
    model: string;
    ready: boolean;
    checks: {
      openaiApiKey: boolean;
      model: boolean;
      webhookSecret: boolean;
      enabledFlag: boolean;
    };
  };
}

/**
 * Shows which voice stack answers calls right now (Retell stays the
 * production default) and how ready the OpenAI Realtime standby is. The
 * switch itself is deliberately env-var-only: set OPENAI_REALTIME_ENABLED
 * in Replit Secrets and republish — nothing in the UI can flip production
 * voice by accident.
 */
export function VoiceRuntimeCard() {
  const [status, setStatus] = useState<RuntimeStatus | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/owner/voice-runtime", { credentials: "include" })
      .then((res) => res.json())
      .then((json) => {
        if (!cancelled && json?.success) setStatus(json.data);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const checkRow = (label: string, ok: boolean) => (
    <span className="inline-flex items-center gap-1.5 text-xs text-gray-600">
      {ok ? (
        <CheckCircle className="h-3.5 w-3.5 text-emerald-500" />
      ) : (
        <Circle className="h-3.5 w-3.5 text-gray-300" />
      )}
      {label}
    </span>
  );

  return (
    <section className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
      <div className="flex min-w-0 gap-3 border-b border-gray-100 px-4 py-3">
        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-gray-200 bg-gray-50 text-gray-600">
          <PhoneCall className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-gray-950">Voice Runtime Switch</h2>
          <p className="mt-0.5 text-xs leading-5 text-gray-500">
            Which stack answers calls. Retell stays the production default until the Realtime A/B passes.
          </p>
        </div>
      </div>
      <div className="space-y-3 p-4">
        {loading ? (
          <div className="rounded-md border border-gray-100 bg-gray-50 p-3 text-sm text-gray-500">
            <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />
            Checking runtime status
          </div>
        ) : !status ? (
          <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
            Could not load runtime status.
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-gray-200 p-3">
              <div>
                <p className="text-sm font-semibold text-gray-950">Retell</p>
                <p className="text-xs text-gray-500">
                  {status.retell.configured ? "Configured" : "Missing API key / agent id"}
                </p>
              </div>
              {status.active === "retell" ? (
                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                  Active — answering calls
                </span>
              ) : (
                <span className="rounded-full border border-gray-200 bg-gray-50 px-2.5 py-1 text-xs font-semibold text-gray-600">
                  Standby
                </span>
              )}
            </div>

            <div className="rounded-lg border border-gray-200 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-gray-950">OpenAI Realtime</p>
                  <p className="text-xs text-gray-500">Model: {status.realtime.model}</p>
                </div>
                {status.active === "openai_realtime" ? (
                  <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                    Active — answering calls
                  </span>
                ) : status.realtime.ready ? (
                  <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700">
                    Ready to enable
                  </span>
                ) : (
                  <span className="rounded-full border border-gray-200 bg-gray-50 px-2.5 py-1 text-xs font-semibold text-gray-600">
                    Waiting on setup
                  </span>
                )}
              </div>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5">
                {checkRow("OpenAI API key", status.realtime.checks.openaiApiKey)}
                {checkRow("Model id set", status.realtime.checks.model)}
                {checkRow("Webhook secret", status.realtime.checks.webhookSecret)}
                {checkRow("Enabled flag", status.realtime.checks.enabledFlag)}
              </div>
            </div>

            <p className="text-xs leading-5 text-gray-500">
              To switch when access lands: in Replit Secrets set{" "}
              <code className="rounded bg-gray-100 px-1 py-0.5 text-[11px]">OPENAI_REALTIME_ENABLED=true</code>,{" "}
              <code className="rounded bg-gray-100 px-1 py-0.5 text-[11px]">OPENAI_REALTIME_MODEL=&lt;new model id&gt;</code>{" "}
              and the webhook secret, then republish. Roll back instantly by setting the flag to{" "}
              <code className="rounded bg-gray-100 px-1 py-0.5 text-[11px]">false</code>. Test-number wiring steps live in the Codex handoff prompt.
            </p>
          </>
        )}
      </div>
    </section>
  );
}
