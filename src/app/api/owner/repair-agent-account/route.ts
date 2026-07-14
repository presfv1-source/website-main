import { NextResponse } from "next/server";
import { clerkClient } from "@clerk/nextjs/server";
import { and, eq, ilike, or, sql } from "drizzle-orm";
import { getSession } from "@/lib/auth";
import { requireSuperAdmin } from "@/lib/guards";
import { db } from "@/lib/db";
import { users, leads, agentTasks } from "@/lib/db/schema";

/**
 * One-off, super_admin-only repair for presfv1@gmail.com.
 *
 * Fixes an account that was mis-created as a platform admin inside a stray
 * Clerk organization. It:
 *   1. Detaches presfv1 from the stray "Preston's Organization" and deletes it.
 *   2. Strips platform admin (Clerk platform_role metadata + DB platform_role).
 *   3. Attaches presfv1 to Test Realty as role=agent, linked to the existing
 *      "Preston" agent record (matched by email).
 *   4. Dedupes the two "Preston" agents on Test Realty: keeps the presfv1 row,
 *      reassigns its leads + agent tasks to the keeper, deactivates the duplicate.
 *
 * SAFETY:
 *   - DRY-RUN by default. Pass { "confirm": true } to actually apply changes.
 *   - Only ever touches presfv1@gmail.com, its Test Realty duplicates, and the
 *     stray "Preston's Organization". It NEVER modifies any other account.
 *   - Refuses to touch the caller's own account or any super_admin row.
 *   - Idempotent: safe to run repeatedly; a second run is a no-op.
 */

const TARGET_EMAIL = "presfv1@gmail.com";
const TARGET_BROKERAGE_ID = "02569b41-13b8-43c8-9588-cd26515e3a0f";
const STRAY_ORG_NAME = "Preston's Organization";

type Action = {
  entity: string;
  action: string;
  detail: string;
  applied: boolean;
};

export async function POST(request: Request) {
  const session = await getSession();
  const deny = requireSuperAdmin(session);
  if (deny) return deny;

  let confirm = false;
  let expectedDuplicateIds: string[] | null = null;
  try {
    const body = (await request.json().catch(() => ({}))) as {
      confirm?: boolean;
      expectedDuplicateIds?: unknown;
    };
    confirm = body?.confirm === true;
    if (Array.isArray(body?.expectedDuplicateIds)) {
      expectedDuplicateIds = body.expectedDuplicateIds
        .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
        .map((v) => v.trim());
    }
  } catch {
    confirm = false;
  }
  const dryRun = !confirm;

  const actions: Action[] = [];
  const warnings: string[] = [];
  const record = (entity: string, action: string, detail: string) =>
    actions.push({ entity, action, detail, applied: confirm });

  // ---- Guard: never operate on the caller's own account ----------------------
  if (session?.email?.trim().toLowerCase() === TARGET_EMAIL) {
    return NextResponse.json(
      {
        success: false,
        error:
          "Refusing to run: the target account is the caller. This endpoint must be run by a DIFFERENT super_admin.",
      },
      { status: 400 }
    );
  }

  // ===========================================================================
  // STEP 1 — Resolve the DB keeper (presfv1) and duplicate Preston agent rows
  // ===========================================================================
  let keeper = await db
    .select()
    .from(users)
    .where(sql`lower(${users.email}) = ${TARGET_EMAIL}`)
    .limit(1)
    .then((r) => r[0] ?? null);

  // All "Preston" candidates on Test Realty (name match OR the presfv1 email).
  const candidates = await db
    .select()
    .from(users)
    .where(
      and(
        eq(users.brokerageId, TARGET_BROKERAGE_ID),
        or(ilike(users.name, "%preston%"), sql`lower(${users.email}) = ${TARGET_EMAIL}`)
      )
    );

  record(
    "db:scan",
    "found",
    `keeper=${keeper ? `${keeper.id} (${keeper.email})` : "NONE"}; ` +
      `candidates_on_test_realty=${candidates.length} [${candidates
        .map((c) => `${c.name ?? "?"}<${c.email}> id=${c.id} active=${c.isActive}`)
        .join(" | ")}]`
  );

  // Duplicates = Preston rows on Test Realty that are NOT the keeper and not the
  // presfv1 email, and are NOT a super_admin (never touch an admin account).
  const duplicates = candidates.filter((c) => {
    if (keeper && c.id === keeper.id) return false;
    if (c.email.trim().toLowerCase() === TARGET_EMAIL) return false;
    if (c.platformRole === "super_admin") {
      warnings.push(`Skipped candidate ${c.id} (${c.email}) — it is a super_admin.`);
      return false;
    }
    if (session?.email && c.email.trim().toLowerCase() === session.email.trim().toLowerCase()) {
      warnings.push(`Skipped candidate ${c.id} (${c.email}) — it is the caller.`);
      return false;
    }
    return true;
  });

  // ---- Deterministic-targeting guard ----------------------------------------
  // The name filter ("%preston%") is a discovery aid, not an authorization. To
  // avoid ever touching an unrelated "Preston" on Test Realty, we require the
  // set of duplicates to be unambiguous before applying anything:
  //   - If the caller passed expectedDuplicateIds, we operate on EXACTLY those
  //     rows and hard-fail if the discovered set differs.
  //   - Otherwise we only proceed automatically when there is at most one
  //     duplicate. If more than one is found, we refuse and ask the operator to
  //     re-run with an explicit expectedDuplicateIds list (dry-run shows them).
  const discoveredDupIds = duplicates.map((d) => d.id).sort();
  if (expectedDuplicateIds) {
    const expected = [...new Set(expectedDuplicateIds)].sort();
    const same =
      expected.length === discoveredDupIds.length &&
      expected.every((id, i) => id === discoveredDupIds[i]);
    if (!same) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Aborting: expectedDuplicateIds does not match the duplicates discovered now. " +
            "Re-run a dry run, confirm the IDs, then retry.",
          expectedDuplicateIds: expected,
          discoveredDuplicateIds: discoveredDupIds,
        },
        { status: 409 }
      );
    }
  } else if (duplicates.length > 1) {
    return NextResponse.json(
      {
        success: false,
        error:
          "Aborting: more than one duplicate Preston candidate found. Refusing to guess. " +
          "Re-run with { expectedDuplicateIds: [...] } listing exactly the rows to deactivate.",
        discoveredDuplicateIds: discoveredDupIds,
        candidates: candidates.map((c) => ({
          id: c.id,
          name: c.name,
          email: c.email,
          isActive: c.isActive,
        })),
      },
      { status: 409 }
    );
  }

  // ===========================================================================
  // STEP 2 — Reassign the duplicates' leads + agent tasks to the keeper, then
  //          deactivate the duplicates (soft delete preserves history/FKs).
  // ===========================================================================
  if (keeper) {
    for (const dup of duplicates) {
      const leadRows = await db
        .select({ id: leads.id })
        .from(leads)
        .where(eq(leads.assignedAgentId, dup.id));
      const taskRows = await db
        .select({ id: agentTasks.id })
        .from(agentTasks)
        .where(eq(agentTasks.agentId, dup.id));
      const leadIds = leadRows.map((r) => r.id);
      const taskIds = taskRows.map((r) => r.id);
      const leadCount = leadIds.length;
      const taskCount = taskIds.length;

      record(
        "db:leads",
        "reassign",
        `${leadCount} lead(s) from duplicate ${dup.id} -> keeper ${keeper.id}` +
          (leadCount > 0 ? ` [ids: ${leadIds.join(", ")}]` : "")
      );
      record(
        "db:agent_tasks",
        "reassign",
        `${taskCount} agent task(s) from duplicate ${dup.id} -> keeper ${keeper.id}` +
          (taskCount > 0 ? ` [ids: ${taskIds.join(", ")}]` : "")
      );
      record(
        "db:users",
        "deactivate",
        `duplicate ${dup.id} (${dup.email}) is_active ${dup.isActive} -> false`
      );

      if (confirm) {
        if (leadCount > 0) {
          await db
            .update(leads)
            .set({ assignedAgentId: keeper.id })
            .where(eq(leads.assignedAgentId, dup.id));
        }
        if (taskCount > 0) {
          await db
            .update(agentTasks)
            .set({ agentId: keeper.id })
            .where(eq(agentTasks.agentId, dup.id));
        }
        await db.update(users).set({ isActive: false }).where(eq(users.id, dup.id));
      }
    }
  } else {
    warnings.push(
      `No DB user found with email ${TARGET_EMAIL}. Duplicate dedupe skipped — nothing to merge into.`
    );
  }

  // ===========================================================================
  // STEP 3 — Normalize the keeper: role=agent, on Test Realty, active, no admin.
  // ===========================================================================
  if (keeper) {
    const needsUpdate =
      keeper.role !== "agent" ||
      keeper.brokerageId !== TARGET_BROKERAGE_ID ||
      keeper.isActive !== true ||
      keeper.platformRole != null;
    record(
      "db:users",
      needsUpdate ? "update" : "noop",
      `keeper ${keeper.id}: role ${keeper.role}->agent, brokerage ${keeper.brokerageId}->${TARGET_BROKERAGE_ID}, ` +
        `active ${keeper.isActive}->true, platform_role ${keeper.platformRole ?? "null"}->null`
    );
    if (confirm && needsUpdate) {
      await db
        .update(users)
        .set({
          role: "agent",
          brokerageId: TARGET_BROKERAGE_ID,
          isActive: true,
          platformRole: null,
        })
        .where(eq(users.id, keeper.id));
    }
  }

  // ===========================================================================
  // STEP 4 — Clerk: strip platform admin + org, set role=agent metadata.
  // ===========================================================================
  let clerkUserId: string | null = null;
  try {
    const client = await clerkClient();
    const list = await client.users.getUserList({ emailAddress: [TARGET_EMAIL] });
    const cu =
      list.data.find((u) =>
        u.emailAddresses.some((e) => e.emailAddress.trim().toLowerCase() === TARGET_EMAIL)
      ) ?? null;

    if (!cu) {
      warnings.push(`No Clerk user found for ${TARGET_EMAIL}. Clerk steps skipped.`);
    } else {
      clerkUserId = cu.id;
      if (session?.userId === cu.id) {
        return NextResponse.json(
          {
            success: false,
            error: "Refusing to run: target Clerk user is the caller.",
          },
          { status: 400 }
        );
      }

      // 4a. Stray organization membership(s).
      const memberships = await client.users.getOrganizationMembershipList({ userId: cu.id });
      for (const m of memberships.data) {
        const orgName = m.organization?.name ?? "";
        const orgId = m.organization?.id;
        if (orgName === STRAY_ORG_NAME && orgId) {
          record(
            "clerk:organization",
            "delete",
            `org "${orgName}" (${orgId}) — presfv1 membership role=${m.role}`
          );
          if (confirm) {
            try {
              await client.organizations.deleteOrganization(orgId);
            } catch (e) {
              // Fall back to just removing the membership if delete is blocked.
              warnings.push(
                `deleteOrganization(${orgId}) failed (${e instanceof Error ? e.message : e}); removing membership instead.`
              );
              await client.organizations.deleteOrganizationMembership({
                organizationId: orgId,
                userId: cu.id,
              });
            }
          }
        } else if (orgId) {
          warnings.push(
            `Left untouched: org "${orgName}" (${orgId}) — not the stray target org.`
          );
        }
      }

      // 4b. publicMetadata: strip platform_role, set role=agent (+ agentId).
      const meta = (cu.publicMetadata ?? {}) as Record<string, unknown>;
      const hadPlatformRole = "platform_role" in meta;
      const nextMeta: Record<string, unknown> = { ...meta };
      delete nextMeta.platform_role;
      nextMeta.role = "agent";
      if (keeper) nextMeta.agentId = keeper.id;

      record(
        "clerk:user",
        "update_metadata",
        `strip platform_role(had=${hadPlatformRole}), set role=agent` +
          (keeper ? `, agentId=${keeper.id}` : "")
      );
      if (confirm) {
        await client.users.updateUser(cu.id, { publicMetadata: nextMeta });
      }

      // Link keeper.clerkId if missing.
      if (keeper && keeper.clerkId !== cu.id) {
        record(
          "db:users",
          "link_clerk_id",
          `keeper ${keeper.id} clerk_id ${keeper.clerkId ?? "null"} -> ${cu.id}`
        );
        if (confirm) {
          await db.update(users).set({ clerkId: cu.id }).where(eq(users.id, keeper.id));
        }
      }
    }
  } catch (e) {
    warnings.push(`Clerk step error: ${e instanceof Error ? e.message : String(e)}`);
  }

  return NextResponse.json({
    success: true,
    dryRun,
    message: dryRun
      ? "DRY RUN — no changes were applied. Re-POST with { \"confirm\": true } to execute."
      : "Repair executed. Every applied change is listed below.",
    target: {
      email: TARGET_EMAIL,
      brokerageId: TARGET_BROKERAGE_ID,
      strayOrgName: STRAY_ORG_NAME,
      clerkUserId,
      keeperUserId: keeper?.id ?? null,
      duplicateUserIds: duplicates.map((d) => d.id),
    },
    actionCount: actions.length,
    actions,
    warnings,
  });
}
