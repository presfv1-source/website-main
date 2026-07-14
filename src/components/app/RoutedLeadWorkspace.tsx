"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { LeadDrawer } from "@/components/app/LeadDrawer";
import { leadWorkspaceCloseDestination } from "@/lib/ui/lead-route-paths";

interface RoutedLeadWorkspaceProps {
  leadId: string;
  callbackSlaMins?: number;
  focusAssign?: boolean;
  initialTab?: "overview" | "messages";
  returnTo?: string;
}

/**
 * Route host for the canonical lead workspace.
 *
 * LeadDrawer remains the single feature-complete workspace component; this
 * host gives it a stable, bookmarkable URL and reliable Back/close behavior.
 */
export function RoutedLeadWorkspace({
  leadId,
  callbackSlaMins = 30,
  focusAssign = false,
  initialTab = "overview",
  returnTo,
}: RoutedLeadWorkspaceProps) {
  const router = useRouter();
  const [open, setOpen] = useState(true);

  const closeWorkspace = useCallback(() => {
    setOpen(false);
    // `document.referrer` does not change during Next.js client navigation.
    // Use the explicit, validated originating surface when present. Direct
    // SMS/email/bookmark visits omit it and safely close to the lead queue.
    router.replace(leadWorkspaceCloseDestination(returnTo), { scroll: false });
  }, [returnTo, router]);

  return (
    <LeadDrawer
      leadId={leadId}
      open={open}
      onClose={closeWorkspace}
      callbackSlaMins={callbackSlaMins}
      focusAssign={focusAssign}
      initialTab={initialTab}
    />
  );
}
