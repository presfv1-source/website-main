import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { requireAppRouteAccess } from "@/lib/guards";

export default async function SettingsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSession();
  const target = requireAppRouteAccess("/app/settings", session);
  if (target) redirect(target);
  return <>{children}</>;
}
