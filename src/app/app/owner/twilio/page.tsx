import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getSession } from "@/lib/auth";
import { TwilioDiagnosticsClient } from "./TwilioDiagnosticsClient";

export const dynamic = "force-dynamic";

export default async function OwnerTwilioPage() {
  const session = await getSession();
  if (!session) redirect("/");
  if (session.platformRole !== "super_admin") {
    return (
      <div className="p-8">
        <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-red-800">
          <h2 className="text-lg font-semibold">Forbidden</h2>
          <p className="text-sm">This page is restricted to platform super-admins.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6">
      <div>
        <Link
          href="/app/owner"
          className="mb-3 inline-flex items-center gap-1.5 text-xs font-medium text-gray-500 hover:text-gray-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Admin Console
        </Link>
        <h1 className="text-2xl font-semibold tracking-normal text-gray-950">Twilio Diagnostics</h1>
        <p className="text-sm text-gray-500 mt-1">
          Inspect platform Twilio credentials, list owned numbers and webhook URLs, and send a smoke-test SMS.
        </p>
      </div>
      <TwilioDiagnosticsClient />
    </div>
  );
}
