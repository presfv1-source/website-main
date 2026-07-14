import { createClerkClient } from "@clerk/backend";

const client = createClerkClient({ secretKey: process.env.CLERK_SECRET_KEY });

const email = process.argv[2] || "grok-test@leadhandler.ai";
const password =
  process.argv[3] ||
  "Grok" + Math.random().toString(36).slice(2, 8) + "X9!" + Math.random().toString(36).slice(2, 6) + "Aa";

try {
  const existing = await client.users.getUserList({ emailAddress: [email] });
  let user;
  let alreadyExisted = false;
  if (existing.data.length > 0) {
    user = existing.data[0];
    alreadyExisted = true;
    await client.users.updateUser(user.id, {
      publicMetadata: {
        ...(user.publicMetadata ?? {}),
        platform_role: "super_admin",
        role: "broker",
      },
    });
    await client.users.updateUser(user.id, {
      password,
      signOutOfOtherSessions: true,
      skipPasswordChecks: true,
    });
  } else {
    user = await client.users.createUser({
      emailAddress: [email],
      phoneNumber: ["+15555550199"],
      password,
      firstName: "Grok",
      lastName: "Test",
      skipPasswordChecks: true,
      publicMetadata: { platform_role: "super_admin", role: "broker" },
    });
  }
  console.log(JSON.stringify({ ok: true, alreadyExisted, id: user.id, email, password }, null, 2));
} catch (e) {
  console.error("ERR:", e?.errors ? JSON.stringify(e.errors, null, 2) : e?.message || String(e));
  process.exit(1);
}
