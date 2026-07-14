import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { requireAppRouteAccess } from "@/lib/guards";
import { env } from "@/lib/env.mjs";

export const dynamic = "force-dynamic";

const REQUIRED_VARS = [
  "DATABASE_URL",
  "TWILIO_ACCOUNT_SID",
  "TWILIO_AUTH_TOKEN",
  "TWILIO_PHONE_NUMBER",
  "CLERK_SECRET_KEY",
  "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY",
  "OPENAI_API_KEY",
  "ANTHROPIC_API_KEY",
  "RETELL_API_KEY",
  "RESEND_API_KEY",
  "STRIPE_SECRET_KEY",
  "STRIPE_WEBHOOK_SECRET",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "GOOGLE_CALENDAR_REDIRECT_URI",
  "INTEGRATION_ENCRYPTION_KEY",
  "NEXT_PUBLIC_APP_URL",
] as const;

const OPTIONAL_VARS = [
  "TWILIO_MESSAGING_SERVICE_SID",
  "TWILIO_FROM_NUMBER",
  "DEV_ADMIN_EMAIL",
  "NODE_ENV",
] as const;

function statusFor(name: string): "set" | "missing" {
  const value = process.env[name];
  return value && value.trim().length > 0 ? "set" : "missing";
}

export default async function DebugEnvPage() {
  const session = await getSession();
  const target = requireAppRouteAccess("/app/debug-env", session);
  if (target) redirect(target);

  // Touch env to force any startup-time validation issues to surface here too.
  void env;

  const required = REQUIRED_VARS.map((name) => ({ name, status: statusFor(name) }));
  const optional = OPTIONAL_VARS.map((name) => ({ name, status: statusFor(name) }));
  const missingRequired = required.filter((r) => r.status === "missing").length;

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Environment</h1>
        <p className="text-sm text-slate-600 mt-1">
          Super-admin only diagnostic. Shows which environment variables are
          present in this deployment. Values are never displayed.
        </p>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-slate-900">Required</h2>
          <span
            className={`text-xs font-medium px-2 py-1 rounded-full ${
              missingRequired === 0
                ? "bg-emerald-50 text-emerald-700"
                : "bg-amber-50 text-amber-800"
            }`}
          >
            {missingRequired === 0 ? "All set" : `${missingRequired} missing`}
          </span>
        </div>
        <ul className="mt-3 divide-y divide-slate-100">
          {required.map((row) => (
            <li
              key={row.name}
              className="flex items-center justify-between py-2 font-mono text-sm"
            >
              <span className="text-slate-700">{row.name}</span>
              <span
                className={
                  row.status === "set"
                    ? "text-emerald-700"
                    : "text-rose-600"
                }
              >
                {row.status}
              </span>
            </li>
          ))}
        </ul>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="font-semibold text-slate-900">Optional</h2>
        <ul className="mt-3 divide-y divide-slate-100">
          {optional.map((row) => (
            <li
              key={row.name}
              className="flex items-center justify-between py-2 font-mono text-sm"
            >
              <span className="text-slate-700">{row.name}</span>
              <span
                className={
                  row.status === "set"
                    ? "text-emerald-700"
                    : "text-slate-400"
                }
              >
                {row.status}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
