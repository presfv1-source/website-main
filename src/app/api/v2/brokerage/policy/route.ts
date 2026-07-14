import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireRole } from "@/lib/guards";
import { resolveBrokerage } from "@/lib/db/queries";
import { getEffectivePolicy, DEFAULT_BROKERAGE_POLICY, brokerages } from "@/lib/db/schema";
import type { BrokeragePolicy } from "@/lib/db/schema";
import { db } from "@/lib/db";
import { eq } from "drizzle-orm";

export const dynamic = "force-dynamic";

const ALLOWED_POLICY_KEYS = Object.keys(DEFAULT_BROKERAGE_POLICY) as (keyof BrokeragePolicy)[];

export async function GET() {
  try {
    const session = await getSession();
    const deny = requireRole(session, "broker");
    if (deny) return deny;

    const brokerage = await resolveBrokerage(session!.userId);
    const effective = getEffectivePolicy(brokerage);

    const raw = (brokerage.policy ?? {}) as Partial<BrokeragePolicy>;
    const meta = (brokerage.policyMeta ?? {}) as Record<string, string>;

    const policyView = ALLOWED_POLICY_KEYS.map((key) => ({
      key,
      value: effective[key],
      isDefault: raw[key] === undefined || raw[key] === null,
      defaultValue: DEFAULT_BROKERAGE_POLICY[key],
      lastModifiedAt: meta[key] ?? null,
    }));

    return NextResponse.json({
      success: true,
      data: {
        policy: policyView,
        lastModifiedAt: brokerage.updatedAt?.toISOString() ?? null,
        brokerageName: brokerage.name,
      },
    });
  } catch (err) {
    console.error("[brokerage/policy GET]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const session = await getSession();
    const deny = requireRole(session, "broker");
    if (deny) return deny;

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ success: false, error: "Invalid JSON" }, { status: 400 });
    }

    const brokerage = await resolveBrokerage(session!.userId);
    const existingPolicy = (brokerage.policy ?? {}) as Partial<BrokeragePolicy>;
    const existingMeta = (brokerage.policyMeta ?? {}) as Record<string, string>;

    const updatedPolicy: Partial<BrokeragePolicy> = { ...existingPolicy };
    const updatedMeta: Record<string, string> = { ...existingMeta };
    const now = new Date().toISOString();

    let changed = false;
    for (const key of ALLOWED_POLICY_KEYS) {
      if (!(key in body)) continue;
      const val = body[key];
      const defaultVal = DEFAULT_BROKERAGE_POLICY[key];
      if (typeof val !== typeof defaultVal && val !== null) {
        return NextResponse.json(
          { success: false, error: `Invalid type for policy field "${key}"` },
          { status: 400 }
        );
      }
      if (val === null || val === undefined) {
        delete updatedPolicy[key];
      } else {
        (updatedPolicy as Record<string, unknown>)[key] = val;
      }
      updatedMeta[key] = now;
      changed = true;
    }

    if (!changed) {
      return NextResponse.json({ success: true, data: { message: "No policy fields changed" } });
    }

    await db
      .update(brokerages)
      .set({
        policy: updatedPolicy as BrokeragePolicy,
        policyMeta: updatedMeta,
        updatedAt: new Date(),
      })
      .where(eq(brokerages.id, brokerage.id));

    return NextResponse.json({ success: true, data: { message: "Policy updated" } });
  } catch (err) {
    console.error("[brokerage/policy PATCH]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}
