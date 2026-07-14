import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { LeadStatus } from "@/lib/types";
import { labelForStatus, statusBadgeClass } from "@/lib/ui/labels";

/**
 * Lead status pill — broker-facing label + tone come straight from
 * `lib/ui/labels.ts` so this pill always matches the drawer, the leads
 * list, and the agent dashboard (UI audit 2026-06-11). Do not add local
 * label or color maps here.
 */
export function LeadStatusPill({ status, className }: { status: LeadStatus; className?: string }) {
  return (
    <Badge
      variant="secondary"
      className={cn("font-medium rounded-full px-2.5 py-0.5 border", statusBadgeClass(status), className)}
    >
      {labelForStatus(status)}
    </Badge>
  );
}
