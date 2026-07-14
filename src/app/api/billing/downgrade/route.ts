import { NextResponse } from "next/server";

export async function POST() {
  return NextResponse.json(
    { success: false, error: { code: "NOT_APPLICABLE", message: "There is only one plan. Downgrade is not available." } },
    { status: 400 }
  );
}
