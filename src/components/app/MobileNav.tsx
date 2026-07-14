"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Menu } from "lucide-react";
import { cn } from "@/lib/utils";
import { getNavItemsForRole } from "@/lib/nav";
import type { Role } from "@/lib/types";
import { motion } from "framer-motion";

interface MobileNavProps {
  role: Role;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function MobileNav({ role, open, onOpenChange }: MobileNavProps) {
  const pathname = usePathname();
  const groups = getNavItemsForRole(role);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="md:hidden h-11 w-11 min-h-[44px] min-w-[44px] rounded-xl hover:bg-[#f5f5f5] transition-all duration-200 active:scale-95"
        >
          <Menu className="h-5 w-5" aria-hidden />
        </Button>
      </SheetTrigger>
      <SheetContent
        side="left"
        className="w-[280px] max-w-[calc(100vw-2rem)] pt-0 overflow-y-auto bg-white/95 backdrop-blur-2xl border-[#e8e8e8] shadow-[8px_0_30px_rgba(0,0,0,0.1)]"
      >
        <div className="px-4 py-5 border-b border-[#eaeaea]/60 mb-2">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#111] to-[#333] flex items-center justify-center shadow-sm">
              <span className="font-display font-bold text-sm text-white">LH</span>
            </div>
            <span className="font-display font-semibold text-[15px] text-[#111]">
              LeadHandler
            </span>
          </div>
        </div>
        <nav className="flex flex-col gap-2 py-2" aria-label="App navigation">
          {groups.map((group, gi) => (
            <div key={group.label}>
              {gi > 0 && <div className="mx-4 my-2.5 border-t border-[#eaeaea]/50" />}
              <p className="px-4 mb-1.5 text-[10px] font-semibold text-[#a0a0a0] uppercase tracking-[0.12em]">
                {group.label}
              </p>
              <ul className="flex flex-col gap-0.5">
                {group.items.map((item, idx) => {
                  const Icon = item.icon;
                  const isActive =
                    pathname === item.href ||
                    pathname.startsWith(item.href + "/");
                  return (
                    <motion.li
                      key={item.href}
                      initial={{ opacity: 0, x: -12 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: (gi * 3 + idx) * 0.04, duration: 0.25 }}
                    >
                      <Link
                        href={item.href}
                        onClick={() => onOpenChange?.(false)}
                        className={cn(
                          "relative flex items-center gap-3 rounded-xl px-4 py-3 mx-2 min-h-[48px] text-[13px] font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#333] focus-visible:ring-offset-2 active:scale-[0.98]",
                          isActive
                            ? "bg-blue-50 text-blue-700 font-semibold shadow-[0_1px_4px_rgba(59,130,246,0.08)]"
                            : "text-[#6a6a6a] hover:bg-[#f5f5f5]/80 hover:text-[#333333]"
                        )}
                      >
                        {isActive && (
                          <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-6 rounded-r-full bg-blue-600" />
                        )}
                        <div className={cn(
                          "flex items-center justify-center w-8 h-8 rounded-lg transition-all duration-200",
                          isActive
                            ? "bg-blue-600 text-white shadow-sm"
                            : "bg-transparent text-[#999]"
                        )}>
                          <Icon className="size-[16px] shrink-0" aria-hidden />
                        </div>
                        {item.label}
                      </Link>
                    </motion.li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>
      </SheetContent>
    </Sheet>
  );
}
