import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { isSuperAdmin } from "@/lib/guards";

export default async function OwnerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSession();

  if (!isSuperAdmin(session)) {
    redirect("/app/dashboard");
  }

  return <>{children}</>;
}
