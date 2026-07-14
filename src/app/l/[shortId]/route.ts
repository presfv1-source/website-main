import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { leads } from "@/lib/db/schema";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ shortId: string }> },
) {
  const { shortId } = await params;
  const [lead] = await db
    .select({ id: leads.id })
    .from(leads)
    .where(eq(leads.shortId, shortId))
    .limit(1);

  const url = request.nextUrl.clone();
  if (!lead) {
    url.pathname = "/app/leads";
    url.search = "";
    return NextResponse.redirect(url);
  }

  url.pathname = "/app/lead-link";
  url.search = `?id=${encodeURIComponent(lead.id)}`;
  return NextResponse.redirect(url);
}
