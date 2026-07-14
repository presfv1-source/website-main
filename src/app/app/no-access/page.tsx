import { redirect } from "next/navigation";
import { Mail } from "lucide-react";
import { SignOutButton } from "@clerk/nextjs";
import { getSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

/**
 * Landing screen for a signed-in user who has no brokerage membership and no
 * pending invite. They are never shown an org-creation flow — instead we point
 * them at their broker. If they already belong to a brokerage, bounce them home.
 */
export default async function NoAccessPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.brokerageId) redirect("/app/leads");

  return (
    <div className="flex min-h-[80vh] flex-col items-center justify-center px-4">
      <div className="w-full max-w-md text-center space-y-6">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50">
          <Mail className="h-7 w-7 text-blue-600" />
        </div>
        <div className="space-y-2">
          <h1 className="font-display text-2xl font-bold text-[#111]">
            Ask your broker for an invite
          </h1>
          <p className="text-[#666] font-sans text-sm leading-relaxed">
            Your account isn&apos;t connected to a brokerage yet. LeadHandler agent
            access is added by your broker from their Team settings.
          </p>
          <p className="text-[#666] font-sans text-sm leading-relaxed">
            Ask your broker to invite{" "}
            <span className="font-medium text-[#111]">{session.email ?? "your email"}</span>{" "}
            as an agent. Once they do, sign out and back in to see your workspace.
          </p>
        </div>
        <div className="flex flex-col items-center gap-3 pt-2">
          <SignOutButton redirectUrl="/login">
            <button
              type="button"
              className="text-sm font-sans text-[#555] hover:text-[#111] underline underline-offset-2 transition-colors"
            >
              Sign out
            </button>
          </SignOutButton>
          <a
            href="mailto:support@leadhandler.ai?subject=Agent%20access%20help"
            className="text-xs text-[#999] font-sans hover:text-[#555] transition-colors"
          >
            Need help? Contact support@leadhandler.ai
          </a>
        </div>
      </div>
    </div>
  );
}
