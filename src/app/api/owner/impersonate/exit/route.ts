import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireSuperAdmin } from "@/lib/guards";
import { db } from "@/lib/db/index";
import { ownerAuditLog } from "@/lib/db/schema";
import { cookies } from "next/headers";

export async function POST() {
  const session = await getSession();
  const deny = requireSuperAdmin(session);
  if (deny) return deny;

  const cookieStore = await cookies();
  const impersonatedBrokerageId = cookieStore.get("lh_owner_impersonate")?.value ?? null;
  cookieStore.delete("lh_owner_impersonate");

  await db.insert(ownerAuditLog).values({
    actorUserId: session!.userId,
    action: "impersonate_exit",
    brokerageId: impersonatedBrokerageId,
    metadata: {},
  });

  return NextResponse.json({ success: true });
}
