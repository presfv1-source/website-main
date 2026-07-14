import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireRole } from "@/lib/guards";
import {
  getPlaybooksForBrokerage,
  createPlaybook,
  seedDefaultPlaybooks,
  resolveBrokerage,
} from "@/lib/db/queries";

export async function GET() {
  try {
    const session = await getSession();
    const deny = requireRole(session, "broker");
    if (deny) return deny;

    const brokerage = await resolveBrokerage(session!.userId);
    const rows = await getPlaybooksForBrokerage(brokerage.id);

    return NextResponse.json({ success: true, data: rows });
  } catch (err) {
    console.error("[playbooks GET]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await getSession();
    const deny = requireRole(session, "broker");
    if (deny) return deny;

    const body = await request.json().catch(() => null);

    const brokerage = await resolveBrokerage(session!.userId);

    if (body?.action === "seed_defaults") {
      await seedDefaultPlaybooks(brokerage.id);
      const rows = await getPlaybooksForBrokerage(brokerage.id);
      return NextResponse.json({ success: true, data: rows });
    }

    if (!body?.sourceMatch || !body?.displayName) {
      return NextResponse.json(
        { success: false, error: "sourceMatch and displayName are required" },
        { status: 400 }
      );
    }

    const validTones = ["concierge", "direct", "conversational"];
    const validUrgencies = ["low", "medium", "high"];
    const validCtaStyles = ["soft", "direct", "assumptive"];

    if (body.tone && !validTones.includes(body.tone)) {
      return NextResponse.json({ success: false, error: `tone must be one of: ${validTones.join(", ")}` }, { status: 400 });
    }
    if (body.urgency && !validUrgencies.includes(body.urgency)) {
      return NextResponse.json({ success: false, error: `urgency must be one of: ${validUrgencies.join(", ")}` }, { status: 400 });
    }
    if (body.ctaStyle && !validCtaStyles.includes(body.ctaStyle)) {
      return NextResponse.json({ success: false, error: `ctaStyle must be one of: ${validCtaStyles.join(", ")}` }, { status: 400 });
    }
    if (body.handoffThreshold !== undefined) {
      const ht = Number(body.handoffThreshold);
      if (isNaN(ht) || ht < 0 || ht > 100) {
        return NextResponse.json({ success: false, error: "handoffThreshold must be 0-100" }, { status: 400 });
      }
    }
    if (body.maxFollowUps !== undefined) {
      const mf = Number(body.maxFollowUps);
      if (isNaN(mf) || mf < 0 || mf > 20) {
        return NextResponse.json({ success: false, error: "maxFollowUps must be 0-20" }, { status: 400 });
      }
    }

    const row = await createPlaybook({
      brokerageId: brokerage.id,
      sourceMatch: body.sourceMatch,
      leadTypeMatch: body.leadTypeMatch ?? null,
      displayName: body.displayName,
      tone: body.tone,
      urgency: body.urgency,
      maxFollowUps: body.maxFollowUps != null ? Number(body.maxFollowUps) : undefined,
      qualificationFocus: body.qualificationFocus,
      ctaStyle: body.ctaStyle,
      handoffThreshold: body.handoffThreshold != null ? Number(body.handoffThreshold) : undefined,
      isActive: body.isActive,
    });

    return NextResponse.json({ success: true, data: row }, { status: 201 });
  } catch (err) {
    console.error("[playbooks POST]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}
