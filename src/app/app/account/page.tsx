"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useClerk } from "@clerk/nextjs";
import Link from "next/link";
import { PageHeader } from "@/components/app/PageHeader";
import { CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Skeleton } from "@/components/ui/skeleton";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { GlowCard } from "@/components/app/GlowCard";
import {
  BellRing,
  Building2,
  CheckCircle2,
  ChevronRight,
  Lock,
  LogOut,
  Mail,
  Phone,
  Save,
  Shield,
  User,
  UserCheck,
} from "lucide-react";
import { toast } from "sonner";
import { motion } from "framer-motion";
import { avatarColor } from "@/lib/ui";

function roleLabel(role: string | undefined): string {
  if (role === "owner") return "Owner";
  if (role === "broker") return "Broker";
  if (role === "agent") return "Agent";
  return "User";
}

const stagger = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.06 } },
};

const fadeUp = {
  hidden: { opacity: 0, y: 12 },
  show: { opacity: 1, y: 0, transition: { duration: 0.35, ease: [0.25, 0.46, 0.45, 0.94] as const } },
};

type SessionView = {
  name?: string;
  email?: string;
  phone?: string;
  role: string;
  effectiveRole?: string;
  demoEnabled?: boolean;
};

export default function AccountPage() {
  const router = useRouter();
  const { signOut } = useClerk();
  const [session, setSession] = useState<SessionView | null>(null);
  const [loading, setLoading] = useState(true);
  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");

  useEffect(() => {
    fetch("/api/auth/session", { credentials: "include" })
      .then((r) => r.json())
      .then((sessionRes) => {
        if (sessionRes.success && sessionRes.data) {
          const data = sessionRes.data as Partial<SessionView>;
          const role = data.role ?? "broker";
          setSession({ ...data, role, effectiveRole: data.effectiveRole ?? role });
          setEditName(data.name ?? "");
          setEditPhone(data.phone ?? "");
        }
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  async function handleLogout() {
    toast.success("You have been logged out");
    await signOut({ redirectUrl: "/login" });
  }

  function handleProfileSave() {
    const nextName = editName.trim();
    const nextPhone = editPhone.trim();
    if (
      nextName === (session?.name ?? "").trim() &&
      nextPhone === (session?.phone ?? "").trim()
    ) {
      return;
    }

    fetch("/api/auth/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ name: nextName, phone: nextPhone }),
    })
      .then((r) => r.json())
      .then((data) => {
        if (data.success) {
          setSession((prev) => (prev ? { ...prev, name: nextName, phone: nextPhone } : null));
          toast.success("Profile updated");
          router.refresh();
        } else {
          toast.error(data.error?.message ?? "Could not update profile");
        }
      })
      .catch(() => toast.error("Could not update profile"));
  }

  const displayName = session?.name ?? (editName || "User");
  const initials = displayName
    .split(" ")
    .map((n) => n[0])
    .join("")
    .toUpperCase()
    .slice(0, 2) || "U";
  const color = avatarColor(displayName);
  const hasAlertPhone = Boolean(session?.phone?.trim());

  if (loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-32 rounded-2xl" />
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-64 rounded-2xl" />
          <Skeleton className="h-64 rounded-2xl" />
        </div>
      </div>
    );
  }

  return (
    <motion.div
      className="space-y-6"
      variants={stagger}
      initial="hidden"
      animate="show"
    >
      <motion.div variants={fadeUp}>
        <PageHeader
          title="Account"
          subtitle="Manage your profile, alert contact, and sign-in access."
        />
      </motion.div>

      <motion.div variants={fadeUp}>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              <div
                className="rounded-full p-[2px]"
                style={{ background: `linear-gradient(135deg, ${color}, ${color}88, ${color}44)` }}
              >
                <Avatar className="h-16 w-16 ring-2 ring-white">
                  <AvatarFallback
                    className="text-lg font-display font-semibold text-white"
                    style={{ backgroundColor: color }}
                  >
                    {initials}
                  </AvatarFallback>
                </Avatar>
              </div>
              <div className="min-w-0">
                <p className="text-xl font-display font-semibold text-[#111]">{displayName}</p>
                <p className="text-sm text-[#777] font-sans truncate">{session?.email ?? "No email on file"}</p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 font-sans border border-slate-200">
                    <Building2 className="h-3 w-3 text-slate-500" />
                    {roleLabel(session?.role)}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-700 font-sans border border-emerald-200">
                    <UserCheck className="h-3 w-3" />
                    Signed in
                  </span>
                </div>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-2 text-sm sm:min-w-[260px]">
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Alert phone</p>
                <p className="mt-0.5 font-medium text-slate-900">{hasAlertPhone ? session?.phone : "Not added yet"}</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Access</p>
                <p className="mt-0.5 font-medium text-slate-900">Google-secured account</p>
              </div>
            </div>
          </div>
        </div>
      </motion.div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.1fr)_minmax(360px,0.9fr)]">
        <motion.div variants={fadeUp} className="flex flex-col gap-4">
          <GlowCard accent="blue" hover={false}>
            <CardHeader className="pb-3">
              <CardTitle className="font-display flex items-center gap-2 text-base">
                <User className="h-4.5 w-4.5 text-[#666]" />
                Profile & alert contact
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 pt-0">
              <div className="grid gap-3">
                <div>
                  <Label htmlFor="profile-name" className="font-sans text-[#555] text-[11px] uppercase tracking-wider mb-1 block">Full name</Label>
                  <div className="relative">
                    <User className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#bbb]" />
                    <Input
                      id="profile-name"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      placeholder="Your name"
                      className="pl-9 h-9 text-sm font-sans"
                    />
                  </div>
                </div>
                <div>
                  <Label htmlFor="profile-phone" className="font-sans text-[#555] text-[11px] uppercase tracking-wider mb-1 block">Notification phone</Label>
                  <div className="relative">
                    <Phone className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#bbb]" />
                    <Input
                      id="profile-phone"
                      value={editPhone}
                      onChange={(e) => setEditPhone(e.target.value)}
                      placeholder="(409) 204-3334"
                      className="pl-9 h-9 text-sm font-sans"
                    />
                  </div>
                  <p className="mt-1 text-[11px] text-[#999]">
                    Used for owner alerts like qualified leads, appointments, and escalations.
                  </p>
                </div>
                <div>
                  <Label htmlFor="profile-email" className="font-sans text-[#555] text-[11px] uppercase tracking-wider mb-1 block">Email</Label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#bbb]" />
                    <Input
                      id="profile-email"
                      value={session?.email ?? "-"}
                      readOnly
                      className="pl-9 h-9 text-sm bg-[#fafafa] font-sans"
                    />
                  </div>
                </div>
                <Button
                  onClick={handleProfileSave}
                  size="sm"
                  className="bg-blue-600 hover:bg-blue-700 text-white font-sans gap-1.5 h-10"
                >
                  <Save className="h-3.5 w-3.5" />
                  Save Changes
                </Button>
              </div>
            </CardContent>
          </GlowCard>
        </motion.div>

        <motion.div variants={fadeUp} className="flex flex-col gap-4">
          <GlowCard accent="green" hover={false}>
            <CardHeader className="pb-3">
              <CardTitle className="font-display flex items-center gap-2 text-base">
                <BellRing className="h-4.5 w-4.5 text-[#666]" />
                Notification readiness
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 pt-0">
              <div className="flex items-center justify-between rounded-xl border border-[#e8e8e8] p-3.5">
                <div className="flex items-center gap-3">
                  <div className={`flex h-8 w-8 items-center justify-center rounded-lg ${hasAlertPhone ? "bg-emerald-50" : "bg-amber-50"}`}>
                    {hasAlertPhone ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Phone className="h-3.5 w-3.5 text-amber-600" />
                    )}
                  </div>
                  <div>
                    <p className="font-medium font-sans text-[#333] text-sm">Owner SMS alerts</p>
                    <p className={`text-[11px] font-sans font-medium ${hasAlertPhone ? "text-emerald-600" : "text-amber-700"}`}>
                      {hasAlertPhone ? "Ready to receive alerts" : "Add a phone number to enable SMS alerts"}
                    </p>
                  </div>
                </div>
              </div>
              <p className="text-xs text-[#888] leading-relaxed">
                LeadHandler uses this contact information when a qualified lead needs a committed callback, an agent misses follow-up, or a routing issue needs attention.
              </p>
            </CardContent>
          </GlowCard>

          <GlowCard accent="green" hover={false}>
            <CardHeader className="pb-3">
              <CardTitle className="font-display flex items-center gap-2 text-base">
                <Shield className="h-4.5 w-4.5 text-[#666]" />
                Security
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5 pt-0">
              <div className="flex items-center justify-between rounded-xl border border-[#e8e8e8] p-3.5 transition-colors hover:bg-[#fafafa] group">
                <div className="flex items-center gap-3">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#f5f5f5]">
                    <Lock className="h-3.5 w-3.5 text-[#666]" />
                  </div>
                  <div>
                    <p className="font-medium font-sans text-[#333] text-sm">Change password</p>
                    <p className="text-[11px] text-[#aaa] font-sans">Reset through your sign-in provider</p>
                  </div>
                </div>
                <Button variant="outline" size="sm" asChild className="font-sans gap-1 h-8 text-xs group-hover:border-[#ccc][0.12]">
                  <Link href="/forgot-password">
                    Change
                    <ChevronRight className="h-3 w-3" />
                  </Link>
                </Button>
              </div>
              <div className="flex items-center justify-between rounded-xl border border-[#e8e8e8] p-3.5 transition-colors hover:bg-[#fafafa]">
                <div className="flex items-center gap-3">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  </div>
                  <div>
                    <p className="font-medium font-sans text-[#333] text-sm">Secure sign-in</p>
                    <p className="text-[11px] text-emerald-600 font-sans font-medium">Active for this account</p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-medium text-emerald-700 font-sans">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  Active
                </span>
              </div>
            </CardContent>
          </GlowCard>

          <Button
            variant="ghost"
            className="text-red-500 hover:text-red-600 hover:bg-red-50 font-sans gap-2 rounded-xl px-4 py-2 self-start"
            onClick={handleLogout}
          >
            <LogOut className="h-4 w-4" />
            Sign out
          </Button>
        </motion.div>
      </div>
    </motion.div>
  );
}
