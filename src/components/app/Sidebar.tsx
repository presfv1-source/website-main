"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useClerkSafe } from "@/components/providers/ClerkSafeProvider";
import { LogOut } from "lucide-react";
import { useUser } from "@/hooks/useUser";
import { cn } from "@/lib/utils";
import type { Role } from "@/lib/types";
import { getNavItemsForRole, isNavItemActive, type NavGroup } from "@/lib/nav";
import { RescueNavBadge } from "./RescueNavBadge";

interface SidebarProps {
  role?: Role;
  className?: string;
  isSuperAdmin?: boolean;
}

export function Sidebar({ role: roleProp, className, isSuperAdmin: isSuperAdminProp = false }: SidebarProps) {
  const pathname = usePathname();
  // Query string is part of "where am I" for nav highlighting now that
  // the Inbox entry deep-links to /app/leads?filter=unread (audit
  // 2026-05-19).
  const currentQuery = useSearchParams();
  const { signOut } = useClerkSafe();
  const { role: roleFromHook } = useUser();
  const role = roleProp ?? roleFromHook;
  const groups = getNavItemsForRole(role, isSuperAdminProp);

  const navContent = (
    <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto px-3 py-5 scrollbar-thin" aria-label="App navigation">
      {groups.map((group, si) => (
          <div key={group.label} className={cn(si > 0 && "mt-5")}>
            <div
              className="flex items-center justify-between w-full px-3 py-1.5 mb-1"
            >
              <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                {group.label}
              </span>
            </div>
              {group.items.map((item) => {
                const Icon = item.icon;
                // Audit 2026-05-19: nav hrefs can now carry a query
                // string (e.g. Inbox → /app/leads?filter=unread). Match
                // pathname AND the inbound query keys so the right tab
                // highlights — and the plain Leads tab doesn't also
                // light up when we're in the Inbox view.
                const isActive = isNavItemActive(item.href, pathname, currentQuery);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={cn(
                      "relative flex items-center gap-2.5 px-3 py-2 rounded-lg transition-all duration-150 group/item",
                      isActive
                        ? "bg-blue-50 text-blue-600 font-semibold shadow-sm shadow-blue-500/5"
                        : "text-slate-500 hover:bg-slate-50 hover:text-slate-700"
                    )}
                  >
                    <div className={cn(
                      "flex items-center justify-center transition-colors duration-150",
                      isActive
                        ? "text-blue-600"
                        : "text-slate-400 group-hover/item:text-slate-500"
                    )}>
                      <Icon className="w-[18px] h-[18px] flex-shrink-0" />
                    </div>
                    <span className="text-[13px] font-medium font-sans whitespace-nowrap truncate">
                      {item.label}
                    </span>
                    {item.href === "/app/rescue" && <RescueNavBadge />}
                    {isActive && (
                      <div className="absolute right-0 top-1/2 -translate-y-1/2 w-[3px] h-4 rounded-l-full bg-blue-600" />
                    )}
                  </Link>
                );
              })}
          </div>
      ))}
    </nav>
  );

  const bottomSection = (
    <div className="border-t border-slate-100 p-3 mt-auto shrink-0">
      <button
        type="button"
        onClick={() => signOut({ redirectUrl: "/login" })}
        className="flex items-center gap-3 w-full px-3 py-2.5 rounded-xl text-slate-400 hover:bg-red-50 hover:text-red-600 text-[13px] font-sans transition-all duration-200 group/sign-out"
      >
        <LogOut className="w-4 h-4 flex-shrink-0 transition-transform duration-200 group-hover/sign-out:-translate-x-0.5" />
        <span>Sign out</span>
      </button>
    </div>
  );

  return (
    <aside
      className={cn(
        "hidden md:flex flex-col fixed left-0 top-0 z-40 h-full w-[220px] bg-white border-r border-slate-100",
        className
      )}
    >
      <div className="px-4 py-5 border-b border-slate-100 shrink-0">
        <Link
          href="/app/dashboard"
          className="flex items-center gap-3 rounded-xl px-2 py-2 min-h-[44px] text-slate-900 transition-all duration-200 hover:bg-slate-50 group"
        >
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-600 to-blue-700 flex items-center justify-center shadow-sm shadow-blue-500/15 transition-transform duration-200 group-hover:scale-105">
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
          <span className="text-sm font-display font-semibold whitespace-nowrap truncate text-slate-900">
            LeadHandler
          </span>
        </Link>
      </div>
      {navContent}
      {bottomSection}
    </aside>
  );
}

export function SidebarNavContent({
  role,
  onLinkClick,
  isSuperAdmin: isSuperAdminProp = false,
}: {
  role: Role;
  onLinkClick?: () => void;
  isSuperAdmin?: boolean;
}) {
  const pathname = usePathname();
  const currentQuery = useSearchParams();
  const groups = getNavItemsForRole(role, isSuperAdminProp);

  return (
    <nav className="flex flex-col gap-0.5 py-3 px-2" aria-label="App navigation">
      {groups.map((group, si) => (
        <div key={group.label} className={cn(si > 0 && "mt-5")}>
          <div className="px-3 py-1.5 mb-1">
            <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400">
              {group.label}
            </span>
          </div>
          {group.items.map((item) => {
            const Icon = item.icon;
            const isActive = isNavItemActive(item.href, pathname, currentQuery);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onLinkClick}
                className={cn(
                  "relative flex items-center gap-2.5 px-3 py-2.5 rounded-lg transition-all duration-150 active:scale-[0.98]",
                  isActive
                    ? "bg-blue-50 text-blue-600 font-semibold"
                    : "text-slate-500 hover:bg-slate-50 hover:text-slate-700"
                )}
              >
                <div className={cn(
                  "flex items-center justify-center transition-colors duration-150",
                  isActive
                    ? "text-blue-600"
                    : "text-slate-400"
                )}>
                  <Icon className="w-[18px] h-[18px] flex-shrink-0" />
                </div>
                <span className="text-[13px] font-medium font-sans">{item.label}</span>
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
