import { NextRequest, NextResponse } from "next/server";
import { seedDatabase, clearSeedData } from "@/lib/db/seed";
import { auth, currentUser } from "@clerk/nextjs/server";
import { getSession } from "@/lib/auth";
import { isSuperAdmin } from "@/lib/guards";

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!isSuperAdmin(session)) {
    return NextResponse.json({ error: "Access denied" }, { status: 403 });
  }

  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json({ error: "Not authenticated. Please sign in first." }, { status: 401 });
    }

    const user = await currentUser();
    if (!user) {
      return NextResponse.json({ error: "Could not fetch user details." }, { status: 401 });
    }

    const email = user.emailAddresses?.[0]?.emailAddress;
    if (!email) {
      return NextResponse.json({ error: "No email found on your account." }, { status: 400 });
    }

    const name = [user.firstName, user.lastName].filter(Boolean).join(" ") || "Broker Owner";

    const result = await seedDatabase(userId, email, name);

    return NextResponse.json({
      success: true,
      message: "Test data created successfully! Refresh your dashboard to see it.",
      data: result,
    });
  } catch (error: any) {
    console.error("Seed error:", error);
    return NextResponse.json(
      { error: error?.message ?? "Failed to seed database" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const session = await getSession();
  if (!isSuperAdmin(session)) {
    return NextResponse.json({ error: "Access denied" }, { status: 403 });
  }

  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
    }

    const result = await clearSeedData();
    return NextResponse.json({
      success: true,
      message: "Test data cleared.",
      data: result,
    });
  } catch (error: any) {
    console.error("Clear seed error:", error);
    return NextResponse.json(
      { error: error?.message ?? "Failed to clear data" },
      { status: 500 }
    );
  }
}
