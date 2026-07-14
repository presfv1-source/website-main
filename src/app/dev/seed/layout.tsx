import { notFound } from "next/navigation";
import { getSession } from "@/lib/auth";
import { isSuperAdmin } from "@/lib/guards";

export default async function SeedLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (!isSuperAdmin(session)) {
    notFound();
  }
  return <>{children}</>;
}
