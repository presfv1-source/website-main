import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { requireAppRouteAccess } from "@/lib/guards";
import { PolicyClient } from "./PolicyClient";

export const dynamic = "force-dynamic";

export default async function PolicyPage() {
  const session = await getSession();
  const target = requireAppRouteAccess("/app/settings/policy", session);
  if (target) redirect(target);
  return <PolicyClient />;
}
