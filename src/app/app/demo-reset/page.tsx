import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { isSuperAdmin } from "@/lib/guards";
import { getBrokerageById } from "@/lib/db/queries";
import { DemoResetClient } from "./DemoResetClient";

export const dynamic = "force-dynamic";

export default async function DemoResetPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  if (!isSuperAdmin(session)) redirect("/app");

  const brokerage = session.brokerageId
    ? await getBrokerageById(session.brokerageId)
    : null;

  return <DemoResetClient currentName={brokerage?.name ?? ""} />;
}
