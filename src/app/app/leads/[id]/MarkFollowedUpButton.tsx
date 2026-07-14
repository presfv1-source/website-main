"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

interface MarkFollowedUpButtonProps {
  leadId: string;
  fullWidth?: boolean;
  primary?: boolean;
}

// TODO: There is no dedicated "mark followed up" endpoint. We approximate by
// patching status to "qualified" (clears the needs_action flag and signals
// that the human reviewed the lead). Replace with a purpose-built endpoint
// when one exists.
export function MarkFollowedUpButton({
  leadId,
  fullWidth,
  primary,
}: MarkFollowedUpButtonProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function handleClick() {
    setLoading(true);
    try {
      const res = await fetch(`/api/v2/leads/${leadId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ status: "qualified" }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast.error(data?.error?.message ?? data?.error ?? "Couldn't update lead");
        return;
      }
      toast.success("Marked as followed up");
      router.refresh();
    } catch {
      toast.error("Couldn't update lead");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Button
      type="button"
      size="sm"
      variant={primary ? "default" : "outline"}
      className={fullWidth ? "w-full sm:w-auto gap-1.5" : "gap-1.5"}
      onClick={handleClick}
      disabled={loading}
    >
      {loading ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      ) : (
        <CheckCircle2 className="h-3.5 w-3.5" />
      )}
      Mark Followed Up
    </Button>
  );
}
