"use client";

import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useClerkSafe } from "@/components/providers/ClerkSafeProvider";
import { User, LogOut, ChevronDown, Shield } from "lucide-react";
import { cn } from "@/lib/utils";
import { avatarColor } from "@/lib/ui";
import { toast } from "sonner";
import type { Role } from "@/lib/types";

const VIEW_AS_COOKIE = "lh_view_as";
const VIEW_AS_STORAGE = "viewAsRole";
const ROLES: Role[] = ["owner", "broker", "agent"];

function viewAsLabel(r: Role) {
  if (r === "owner") return "Owner";
  if (r === "broker") return "Broker";
  return "Agent";
}

interface AccountMenuProps {
  name: string;
  role: Role;
  effectiveRole: Role;
  platformRole?: "super_admin" | null;
  demoEnabled?: boolean;
  className?: string;
}

function getRoleLabel(
  role: Role,
  effectiveRole: Role,
  platformRole?: "super_admin" | null
): string {
  const isViewingAs = role === "owner" && effectiveRole !== role;
  if (isViewingAs) {
    const simLabel = effectiveRole === "broker" ? "Broker"
      : effectiveRole === "agent" ? "Agent"
      : "Owner";
    return `Viewing as ${simLabel}`;
  }
  if (platformRole === "super_admin") return "Platform Admin";
  if (effectiveRole === "owner") return "Owner";
  if (effectiveRole === "broker") return "Broker";
  return "Agent";
}

export function AccountMenu({
  name,
  role,
  effectiveRole,
  platformRole = null,
  demoEnabled = false,
  className,
}: AccountMenuProps) {
  const [open, setOpen] = useState(false);
  const [adminToolsOpen, setAdminToolsOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const { signOut } = useClerkSafe();

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    if (open) {
      document.addEventListener("mousedown", handleClickOutside);
      return () => document.removeEventListener("mousedown", handleClickOutside);
    }
  }, [open]);

  useEffect(() => {
    if (!open) {
      setAdminToolsOpen(false);
    }
  }, [open]);

  useEffect(() => {
    function handleEsc(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    if (open) {
      document.addEventListener("keydown", handleEsc);
      return () => document.removeEventListener("keydown", handleEsc);
    }
  }, [open]);

  async function handleLogout() {
    setOpen(false);
    document.cookie = `${VIEW_AS_COOKIE}=; path=/; max-age=0`;
    sessionStorage.removeItem(VIEW_AS_STORAGE);
    await signOut({ redirectUrl: "/login" });
  }

  function handleViewAs(r: Role) {
    document.cookie = `${VIEW_AS_COOKIE}=${r}; path=/; max-age=86400; SameSite=Lax`;
    sessionStorage.setItem(VIEW_AS_STORAGE, r);
    setOpen(false);
    const dest = r === "agent" ? "/app/leads" : "/app/dashboard";
    window.location.href = dest;
  }

  const initials = name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2)
    .toUpperCase() || "U";

  const bgColor = avatarColor(name);
  const roleLabel = getRoleLabel(role, effectiveRole, platformRole);
  const showViewAs = platformRole === "super_admin" && role === "owner";

  return (
    <div ref={menuRef} className={cn("relative", className)}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className={cn(
          "flex items-center gap-2.5 rounded-xl px-2.5 py-1.5 transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#333] focus-visible:ring-offset-2 min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 active:scale-[0.98]",
          open ? "bg-[#f5f5f5]" : "hover:bg-[#f5f5f5]"
        )}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <div
          className="h-8 w-8 rounded-full flex items-center justify-center text-xs font-semibold text-white font-sans flex-shrink-0 ring-2 ring-white shadow-sm"
          style={{ backgroundColor: bgColor }}
        >
          {initials}
        </div>
        <div className="hidden sm:block text-left min-w-0">
          <p className="text-sm font-medium text-[#111111] truncate font-sans leading-tight">
            {name}
          </p>
          <p className="text-[11px] text-[#a0a0a0] font-sans leading-tight">
            {roleLabel}
            {demoEnabled && " (Demo)"}
          </p>
        </div>
        <ChevronDown
          className={cn(
            "h-3.5 w-3.5 text-[#999] transition-transform duration-200 hidden sm:block flex-shrink-0",
            open && "rotate-180"
          )}
        />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full mt-2 w-64 rounded-2xl border border-[#e2e2e2] bg-white/98 backdrop-blur-xl shadow-[0_12px_40px_rgba(0,0,0,0.1),0_4px_12px_rgba(0,0,0,0.05)] z-50 py-1.5 animate-in fade-in-0 slide-in-from-top-2 duration-150 overflow-hidden"
        >
          <div className="px-4 py-2.5 border-b border-[#f1f1f1]">
            <p className="text-sm font-semibold text-[#111] font-sans truncate">{name}</p>
            <p className="text-[11px] text-[#999] font-sans">{roleLabel}{demoEnabled ? " (Demo)" : ""}</p>
          </div>
          {showViewAs && (
            <>
              <div className="px-3 pt-1 pb-2 border-b border-[#f3f3f3]">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => setAdminToolsOpen((prev) => !prev)}
                  className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-[13px] text-[#333] hover:bg-[#f5f5f5] font-medium font-sans transition-all duration-150"
                >
                  <span className="flex items-center gap-2">
                    <Shield className="h-3.5 w-3.5 text-[#777]" />
                    Admin tools
                  </span>
                  <ChevronDown
                    className={cn(
                      "h-3.5 w-3.5 text-[#999] transition-transform duration-200",
                      adminToolsOpen && "rotate-180"
                    )}
                  />
                </button>

                <div className={cn("overflow-hidden transition-all duration-200", adminToolsOpen ? "max-h-96 mt-1.5" : "max-h-0")}>
                  <div className="px-2 pb-1">
                    <p className="text-[10px] font-semibold text-[#a0a0a0] uppercase tracking-wider font-sans">
                      Impersonation
                    </p>
                  </div>
                  {ROLES.map((r) => (
                    <button
                      key={r}
                      type="button"
                      role="menuitem"
                      onClick={() => handleViewAs(r)}
                      className={cn(
                        "flex w-full items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-sm text-[#333] hover:bg-[#f7f7f7] font-sans transition-all duration-150 min-h-[40px]",
                        effectiveRole === r && "text-[#111] font-medium bg-[#fafafa]"
                      )}
                    >
                      {viewAsLabel(r)}
                      {effectiveRole === r && (
                        <span className="text-xs text-[#111] font-semibold">✓</span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
          <div className="mx-3 my-1 border-t border-[#eee]" />
          <Link
            href="/app/account"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2.5 px-4 py-2.5 text-sm text-[#333] hover:bg-[#f5f5f5] font-sans transition-all duration-150 min-h-[44px] md:min-h-[36px]"
          >
            <User className="h-4 w-4 text-[#999]" />
            Profile
          </Link>
          <button
            type="button"
            role="menuitem"
            onClick={handleLogout}
            className="flex w-full items-center gap-2.5 px-4 py-2.5 text-sm text-red-600 hover:bg-red-50/60 font-sans transition-all duration-150 min-h-[44px] md:min-h-[36px]"
          >
            <LogOut className="h-4 w-4 text-red-400" />
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
