"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import { Bell, Menu, MessageSquare, UserPlus, Zap, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { SidebarNavContent } from "./Sidebar";
import { AccountMenu } from "./AccountMenu";
import { cn } from "@/lib/utils";
import { AnimatePresence, motion } from "framer-motion";
import type { Role } from "@/lib/types";
import { useLivePoll } from "@/hooks/useLivePoll";
import { leadDrawerHref, leadFullPageHref, useShouldUseFullPage } from "@/lib/ui/lead-route";

interface NotificationItem {
  id: string;
  type: "lead" | "message" | "system";
  title: string;
  description?: string;
  time: string;
  read: boolean;
  leadId?: string | null;
  notificationType?: string;
}

interface TopbarProps {
  session: { name?: string; role: Role; effectiveRole?: Role } | null;
  demoEnabled: boolean;
  isOwner: boolean;
  isSuperAdmin?: boolean;
  showSuperAdminNav?: boolean;
  onDemoToggle?: (enabled: boolean) => void;
  className?: string;
}

export function Topbar({
  session,
  demoEnabled,
  isOwner,
  isSuperAdmin: isSuperAdminProp = false,
  showSuperAdminNav = false,
  onDemoToggle,
  className,
}: TopbarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [badgeCount, setBadgeCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const effectiveRole = session?.effectiveRole ?? session?.role ?? "agent";
  // Mobile/touch recipients land on the full page; desktop keeps the
  // existing drawer deep-link. Single rule lives in `useShouldUseFullPage`.
  const useFullPage = useShouldUseFullPage();

  const fetchNotifications = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/notifications", { credentials: "include" });
      if (res.ok) {
        const data = await res.json();
        setNotifications(data.notifications ?? []);
        setBadgeCount(data.unreadCount ?? 0);
      }
    } catch {
    } finally {
      setLoading(false);
    }
  }, []);

  const markAsRead = useCallback(async (notificationId: string) => {
    try {
      await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ notificationId }),
      });
      setNotifications((prev) =>
        prev.map((n) => (n.id === notificationId ? { ...n, read: true } : n))
      );
      setBadgeCount((c) => Math.max(0, c - 1));
    } catch {}
  }, []);

  const markAllRead = useCallback(async () => {
    try {
      await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ markAllRead: true }),
      });
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
      setBadgeCount(0);
    } catch {}
  }, []);

  useEffect(() => {
    let mounted = true;
    const pollUnread = async () => {
      try {
        const res = await fetch("/api/notifications?countOnly=1", { credentials: "include" });
        if (res.ok && mounted) {
          const data = await res.json();
          setBadgeCount(data.unreadCount ?? 0);
        }
      } catch {}
    };
    pollUnread();
    return () => { mounted = false; };
  }, []);
  useLivePoll(async () => {
    try {
      const res = await fetch("/api/notifications?countOnly=1", { credentials: "include" });
      if (res.ok) {
        const data = await res.json();
        setBadgeCount(data.unreadCount ?? 0);
      }
    } catch {}
  }, 8000);

  useEffect(() => {
    if (notifOpen) {
      fetchNotifications();
    }
  }, [notifOpen, fetchNotifications]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    }
    if (notifOpen) {
      document.addEventListener("mousedown", handleClickOutside);
      return () => document.removeEventListener("mousedown", handleClickOutside);
    }
  }, [notifOpen]);

  const unreadCount = badgeCount;

  const notifIcon = (type: string) => {
    const colors: Record<string, string> = {
      lead: "text-blue-600 bg-blue-50",
      message: "text-emerald-600 bg-emerald-50",
      system: "text-amber-600 bg-amber-50",
    };
    const colorClass = colors[type] ?? colors.system;
    switch (type) {
      case "lead": return <div className={cn("h-8 w-8 rounded-lg flex items-center justify-center shrink-0", colorClass)}><UserPlus className="h-4 w-4" /></div>;
      case "message": return <div className={cn("h-8 w-8 rounded-lg flex items-center justify-center shrink-0", colorClass)}><MessageSquare className="h-4 w-4" /></div>;
      default: return <div className={cn("h-8 w-8 rounded-lg flex items-center justify-center shrink-0", colorClass)}><Zap className="h-4 w-4" /></div>;
    }
  };

  return (
    <>
      <header
        className={cn(
          "sticky top-0 z-30 flex h-14 items-center gap-4 border-b border-slate-100 bg-white/90 backdrop-blur-xl px-4 sm:px-6 shrink-0",
          className
        )}
      >
        <div className="flex items-center gap-3 flex-1 min-w-0">
          {/*
            Audit 2026-05-19: the slide-out hamburger drawer is removed
            from broker-facing pages. Mobile brokers navigate via the
            bottom tab bar (Home / Leads / Inbox / Settings); the
            desktop left rail remains. We still expose the drawer for
            super admins so Admin and QA Workspace stay reachable on
            mobile.
          */}
          {showSuperAdminNav ? (
            <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
              <SheetTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-10 w-10 min-h-[44px] min-w-[44px] text-slate-400 hover:text-slate-600 hover:bg-slate-50 rounded-xl transition-all duration-200 active:scale-95"
                  aria-label="Open admin menu"
                >
                  <Menu className="h-5 w-5" />
                </Button>
              </SheetTrigger>
              <SheetContent
                side="left"
                className="w-[280px] max-w-[calc(100vw-2rem)] bg-white border-slate-100 p-0 shadow-xl"
              >
                <div className="p-4 border-b border-slate-100">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-600 to-blue-700 flex items-center justify-center shadow-sm shadow-blue-500/15">
                      <svg
                        viewBox="0 0 14 14"
                        fill="none"
                        stroke="white"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="h-3.5 w-3.5"
                      >
                        <path d="M2 7h9M7.5 3L11 7l-3.5 4" />
                      </svg>
                    </div>
                    <span className="font-display font-semibold text-[15px] text-slate-900">
                      LeadHandler
                    </span>
                  </div>
                </div>
                <SidebarNavContent
                  role={effectiveRole}
                  onLinkClick={() => setMobileOpen(false)}
                  isSuperAdmin={showSuperAdminNav}
                />
              </SheetContent>
            </Sheet>
          ) : null}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="relative" ref={notifRef}>
            <Button
              variant="ghost"
              size="icon"
              className={cn(
                "relative h-9 w-9 text-slate-400 hover:text-slate-600 hover:bg-slate-50 rounded-xl transition-all duration-200 active:scale-95",
                notifOpen && "bg-slate-50 text-slate-600"
              )}
              aria-label="Notifications"
              onClick={() => setNotifOpen((o) => !o)}
            >
              <Bell className="h-[18px] w-[18px]" />
              {unreadCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 flex items-center justify-center">
                  <span className="animate-ping absolute inline-flex h-4 w-4 rounded-full bg-red-400 opacity-40" />
                  <span className="relative inline-flex items-center justify-center h-4 w-4 rounded-full bg-red-500 ring-2 ring-white text-[9px] font-bold text-white">
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </span>
                </span>
              )}
            </Button>

            <AnimatePresence>
              {notifOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 8, scale: 0.95 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 8, scale: 0.95 }}
                  transition={{ duration: 0.2, ease: [0.25, 0.46, 0.45, 0.94] as const }}
                  className="absolute right-0 top-full mt-2 w-80 sm:w-96 bg-white rounded-2xl border border-slate-200 shadow-xl z-50 overflow-hidden"
                >
                  <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-100 bg-slate-50/50">
                    <div className="flex items-center gap-2.5">
                      <h3 className="text-sm font-semibold text-slate-900">Notifications</h3>
                      {unreadCount > 0 && (
                        <span className="inline-flex items-center justify-center h-5 min-w-[20px] px-1.5 rounded-full bg-blue-600 text-white text-[10px] font-bold shadow-sm">
                          {unreadCount}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {unreadCount > 0 && (
                        <button
                          onClick={markAllRead}
                          className="text-xs text-slate-400 hover:text-slate-600 transition-colors px-2 py-1 rounded-md hover:bg-slate-100"
                        >
                          Mark all read
                        </button>
                      )}
                      <button
                        onClick={() => setNotifOpen(false)}
                        className="text-slate-400 hover:text-slate-600 transition-colors rounded-lg p-1.5 hover:bg-slate-100 active:scale-95"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <div className="max-h-[360px] overflow-y-auto">
                    {loading ? (
                      <div className="flex items-center justify-center py-12">
                        <div className="w-5 h-5 border-2 border-slate-200 border-t-blue-600 rounded-full animate-spin" />
                      </div>
                    ) : notifications.length > 0 ? (
                      <div>
                        {notifications.map((notif, idx) => (
                          <motion.div
                            key={notif.id}
                            initial={{ opacity: 0, x: -10 }}
                            animate={{ opacity: 1, x: 0 }}
                            transition={{ delay: idx * 0.04, duration: 0.2 }}
                            onClick={() => {
                              if (!notif.read) markAsRead(notif.id);
                              if (notif.leadId) {
                                setNotifOpen(false);
                                router.push(
                                  useFullPage
                                    ? leadFullPageHref(notif.leadId)
                                    : leadDrawerHref(notif.leadId),
                                );
                              }
                            }}
                            className={cn(
                              "flex items-start gap-3 px-4 py-3.5 hover:bg-slate-50 transition-all duration-150 cursor-pointer border-b border-slate-50 last:border-0",
                              !notif.read && "bg-blue-50/30"
                            )}
                          >
                            {notifIcon(notif.type)}
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-medium text-slate-900 truncate">{notif.title}</p>
                              {notif.description && (
                                <p className="text-xs text-slate-500 truncate mt-0.5">{notif.description}</p>
                              )}
                              <p className="text-[11px] text-slate-400 mt-1">{notif.time}</p>
                            </div>
                            {!notif.read && (
                              <span className="w-2 h-2 rounded-full bg-blue-500 shrink-0 mt-2 ring-2 ring-blue-100 animate-pulse" />
                            )}
                          </motion.div>
                        ))}
                      </div>
                    ) : (
                      <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
                        <div className="h-12 w-12 rounded-xl bg-slate-50 flex items-center justify-center mb-3">
                          <Bell className="h-5 w-5 text-slate-300" />
                        </div>
                        <p className="text-sm font-semibold text-slate-500">All caught up</p>
                        <p className="text-xs text-slate-400 mt-1">No new notifications right now</p>
                      </div>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          {session && (
            <AccountMenu
              name={session.name ?? "User"}
              role={session.role}
              effectiveRole={effectiveRole}
              platformRole={isSuperAdminProp ? "super_admin" : null}
              demoEnabled={demoEnabled}
            />
          )}
        </div>
      </header>
    </>
  );
}
