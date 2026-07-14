"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { ArrowLeft, ShieldCheck, Users as UsersIcon } from "lucide-react";

type UserRow = {
  id: string;
  email: string;
  name: string | null;
  role: string;
  platformRole: string | null;
  brokerageId: string | null;
  brokerageName: string | null;
  isActive: boolean;
};

type BrokerageOption = { id: string; name: string };

const ROLE_OPTIONS = ["owner", "broker_pro", "broker_essential", "broker", "agent"];

export default function OwnerUsersPage() {
  const [rows, setRows] = useState<UserRow[]>([]);
  const [brokerageOptions, setBrokerageOptions] = useState<BrokerageOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);

  function load() {
    setLoading(true);
    fetch("/api/owner/users", { credentials: "include" })
      .then((r) => r.json())
      .then((res) => {
        if (res.success && res.data) {
          setRows(res.data.users ?? []);
          setBrokerageOptions(res.data.brokerages ?? []);
        } else {
          toast.error(res.error ?? "Couldn't load users");
        }
      })
      .catch(() => toast.error("Couldn't load users"))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    load();
  }, []);

  function patchUser(userId: string, patch: Record<string, unknown>) {
    setSavingId(userId);
    fetch("/api/owner/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ userId, ...patch }),
    })
      .then((r) => r.json())
      .then((res) => {
        if (res.success) {
          toast.success("User updated");
          load();
        } else {
          toast.error(res.error ?? "Update failed");
        }
      })
      .catch(() => toast.error("Update failed"))
      .finally(() => setSavingId(null));
  }

  return (
    <div className="space-y-6 p-6">
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2">
            <UsersIcon className="h-5 w-5 text-slate-500" />
            <h1 className="text-xl font-semibold text-slate-900">Users & roles</h1>
          </div>
          <p className="mt-1 text-sm text-slate-500">
            Change a user&apos;s role or brokerage. Platform admin accounts and your own account
            are locked here by design.
          </p>
        </div>
        <Button variant="outline" size="sm" asChild>
          <Link href="/app/owner" className="gap-1.5">
            <ArrowLeft className="h-3.5 w-3.5" />
            Platform dashboard
          </Link>
        </Button>
      </div>

      {loading ? (
        <p className="text-sm text-slate-500">Loading users…</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-[11px] uppercase tracking-wider text-slate-500">
                <th className="px-4 py-3">User</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Brokerage</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((u) => {
                const locked = u.platformRole === "super_admin";
                const busy = savingId === u.id;
                return (
                  <tr key={u.id} className="border-b border-slate-100 last:border-0">
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900">{u.name || "—"}</p>
                      <p className="text-xs text-slate-500">{u.email}</p>
                      {locked && (
                        <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-semibold text-violet-700 border border-violet-200">
                          <ShieldCheck className="h-3 w-3" />
                          Platform admin
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <select
                        className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm"
                        value={u.role}
                        disabled={locked || busy}
                        onChange={(e) => patchUser(u.id, { role: e.target.value })}
                      >
                        {ROLE_OPTIONS.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-3">
                      <select
                        className="max-w-[220px] rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm"
                        value={u.brokerageId ?? ""}
                        disabled={locked || busy}
                        onChange={(e) =>
                          patchUser(u.id, { brokerageId: e.target.value === "" ? null : e.target.value })
                        }
                      >
                        <option value="">— none —</option>
                        {brokerageOptions.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          u.isActive
                            ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                            : "bg-slate-100 text-slate-500 border border-slate-200"
                        }`}
                      >
                        {u.isActive ? "Active" : "Inactive"}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 text-xs"
                          disabled={locked || busy}
                          onClick={() => patchUser(u.id, { isActive: !u.isActive })}
                        >
                          {u.isActive ? "Deactivate" : "Activate"}
                        </Button>
                        {locked && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 text-xs text-red-600"
                            disabled={busy}
                            onClick={() => {
                              if (window.confirm(`Remove platform admin from ${u.email}? They become a normal user.`)) {
                                patchUser(u.id, { clearPlatformRole: true });
                              }
                            }}
                          >
                            Remove platform admin
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-sm text-slate-500">
                    No users found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
