---
name: Session identity checks
description: session.dbUserId is optional/best-effort — self/identity gates must also match the Clerk id or they fail open.
---

# Session identity checks

`Session.dbUserId` (`src/lib/auth.ts`) is declared optional and is populated by a
best-effort `getUserByClerkId` lookup. It can be **unset on an otherwise-valid
signed-in session** (including a super_admin). `session.userId` is the Clerk id
and is always present for Clerk sessions; the DB row's Clerk id lives on
`users.clerkId`.

**Rule:** any "is this the caller's own row?" / self-edit / self-lockout guard
must match the target against BOTH identifiers:

```
const isSelf =
  (!!session?.dbUserId && target.id === session.dbUserId) ||
  (!!session?.userId && target.clerkId === session.userId);
```

**Why:** keying a self-edit rail on `dbUserId` alone fails **open** when
`dbUserId` is undefined — e.g. an admin-user-management PATCH could let a
super_admin demote or deactivate their own account despite an explicit "never
your own row" rail.

**How to apply:** whenever you write an authz check that compares the session to
a DB user row (self-edit, ownership, "can't touch yourself"), never trust
`dbUserId` by itself — add the `clerkId === session.userId` fallback.
