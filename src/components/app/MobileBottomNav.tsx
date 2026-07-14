"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { LayoutDashboard, Users, Settings } from "lucide-react";
import type { Role } from "@/lib/types";
import { isNavItemActive } from "@/lib/nav";

interface NavItem {
  href: string;
  label: string;
  icon: React.ElementType;
  roles: Role[];
}

const ALL: Role[] = ["owner", "broker", "broker_pro", "broker_essential", "agent"];
const BROKER_PLUS: Role[] = ["owner", "broker", "broker_pro", "broker_essential"];

// Audit 2026-05-19: Inbox tab retired — Leads is the single canonical
// surface and exposes its own unread filter.
const NAV_ITEMS: NavItem[] = [
  { href: "/app/dashboard", label: "Command", icon: LayoutDashboard, roles: ALL },
  { href: "/app/leads", label: "Queue", icon: Users, roles: ALL },
  { href: "/app/settings", label: "Settings", icon: Settings, roles: BROKER_PLUS },
];

export function MobileBottomNav({ role }: { role: Role }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const items = NAV_ITEMS.filter((item) => item.roles.includes(role));

  return (
    <nav className="fixed md:hidden bottom-0 left-0 right-0 z-40 bg-white border-t border-[#f0f0f0] shadow-[0_-1px_3px_rgba(0,0,0,0.05)] pb-safe pl-safe pr-safe">
      <div className="flex items-center justify-around h-14 px-1 max-w-lg mx-auto">
        {items.map((item) => {
          const isActive = isNavItemActive(item.href, pathname, searchParams);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex flex-col items-center justify-center flex-1 min-h-tap min-w-tap py-2 transition-colors ${
                isActive ? "text-blue-600" : "text-[#999] hover:text-[#666]"
              }`}
            >
              <item.icon className={`h-5 w-5 ${isActive ? "stroke-[2.5]" : ""}`} />
              <span className="text-[10px] mt-0.5 font-medium">{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
