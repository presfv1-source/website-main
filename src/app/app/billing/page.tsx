import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { hasAtLeastRole } from "@/lib/roles";
import { BillingPageClient } from "./BillingPageClient";

export const dynamic = "force-dynamic";

export default async function BillingPage() {
  const session = await getSession();
  const effectiveRole = session?.effectiveRole ?? session?.role ?? "agent";
  if (!hasAtLeastRole(effectiveRole, "owner")) redirect("/app/dashboard");
  const isSuperAdmin = session?.platformRole === "super_admin";
  return <BillingPageClient isSuperAdmin={isSuperAdmin} />;
}
