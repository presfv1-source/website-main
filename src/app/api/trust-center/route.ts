import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { brokerages } from "@/lib/db/schema";
import { getSession } from "@/lib/auth";
import { requireRole } from "@/lib/guards";
import { loadTrustCenterReport } from "@/lib/trust-center/signals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getSession();
  const deny = requireRole(session, "broker");
  if (deny) return deny;

  if (!session?.brokerageId) {
    return Response.json(
      { success: false, error: { code: "NO_BROKERAGE", message: "User has no brokerage" } },
      { status: 400 },
    );
  }

  try {
    const [report, brokerage] = await Promise.all([
      loadTrustCenterReport(session.brokerageId),
      db.query.brokerages.findFirst({
        where: eq(brokerages.id, session.brokerageId),
        columns: { plan: true, sendTestTrafficToRealNumbers: true },
      }),
    ]);
    return Response.json({
      success: true,
      data: {
        ...report,
      },
    });
  } catch (err) {
    console.error("[trust-center] failed to build report:", err);
    return Response.json(
      {
        success: false,
        error: {
          code: "INTERNAL",
          message: err instanceof Error ? err.message : "Failed to build trust report",
        },
      },
      { status: 500 },
    );
  }
}

/**
 * PATCH /api/trust-center
 * Owner-only: toggle whether test traffic is allowed to reach real phone numbers.
 * Body: { sendTestTrafficToRealNumbers: boolean }
 */
export async function PATCH(request: Request) {
  const session = await getSession();
  if (!session?.brokerageId) {
    return Response.json(
      { success: false, error: { code: "UNAUTHORIZED", message: "Sign in required" } },
      { status: 401 },
    );
  }

  if (session.role !== "owner") {
    return Response.json(
      {
        success: false,
        error: {
          code: "FORBIDDEN",
          message: "Only owners can change this setting.",
        },
      },
      { status: 403 },
    );
  }

  let body: { sendTestTrafficToRealNumbers?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { success: false, error: { code: "BAD_REQUEST", message: "Invalid JSON body" } },
      { status: 400 },
    );
  }

  if (typeof body.sendTestTrafficToRealNumbers !== "boolean") {
    return Response.json(
      {
        success: false,
        error: { code: "BAD_REQUEST", message: "sendTestTrafficToRealNumbers must be a boolean" },
      },
      { status: 400 },
    );
  }

  await db
    .update(brokerages)
    .set({ sendTestTrafficToRealNumbers: body.sendTestTrafficToRealNumbers })
    .where(eq(brokerages.id, session.brokerageId));

  console.info(
    `[trust-center] sendTestTrafficToRealNumbers=${body.sendTestTrafficToRealNumbers} set by owner=${session.userId} brokerage=${session.brokerageId}`,
  );

  return Response.json({ success: true, data: { sendTestTrafficToRealNumbers: body.sendTestTrafficToRealNumbers } });
}
