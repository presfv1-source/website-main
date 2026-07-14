import { NextResponse } from "next/server";
import { auth, currentUser, clerkClient } from "@clerk/nextjs/server";
import { env } from "@/lib/env.mjs";

export async function POST() {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const user = await currentUser();
  const email = user?.primaryEmailAddress?.emailAddress?.trim().toLowerCase();
  const devAdmin = env.server.DEV_ADMIN_EMAIL?.trim().toLowerCase();

  if (!email || email !== devAdmin) {
    return NextResponse.json({ error: "Not authorized" }, { status: 403 });
  }

  try {
    const client = await clerkClient();
    await client.users.updateUser(userId, {
      publicMetadata: {
        ...(user?.publicMetadata ?? {}),
        platform_role: "super_admin",
      },
    });
    return NextResponse.json({ success: true, message: "super_admin role set. Refresh the page." });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
