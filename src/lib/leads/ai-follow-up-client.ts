"use client";

import { toast } from "sonner";

export interface AiFollowUpClientResult {
  sent: boolean;
  leadId?: string;
  messagePreview?: string;
  reason?: string;
  reasonCode?: string;
  intent?: string;
}

/**
 * Trigger an AI follow-up for the given lead. Always shows a specific
 * toast — never a silent failure. Returns the parsed result so callers
 * can update local UI state (e.g. refresh the lead, swap to Messages tab).
 */
export async function triggerAiFollowUp(
  leadId: string,
  opts: { silent?: boolean } = {},
): Promise<AiFollowUpClientResult> {
  let toastId: string | number | undefined;
  if (!opts.silent) {
    toastId = toast.loading("Sending AI follow-up…");
  }

  try {
    const res = await fetch(`/api/v2/leads/${leadId}/ai-follow-up`, {
      method: "POST",
      credentials: "include",
    });
    const json = await res.json().catch(() => null as unknown);
    const data: AiFollowUpClientResult =
      (json && typeof json === "object" && "data" in json && json.data
        ? (json.data as AiFollowUpClientResult)
        : { sent: false, reason: "Unexpected response from server." });

    if (!opts.silent) {
      if (data.sent) {
        toast.success(
          data.messagePreview
            ? `AI follow-up sent: "${data.messagePreview}"`
            : "AI follow-up sent.",
          { id: toastId, duration: 7000 },
        );
      } else {
        toast.error(data.reason ?? "Couldn't send AI follow-up.", {
          id: toastId,
          duration: 7000,
        });
      }
    }
    return data;
  } catch (err) {
    console.error("[triggerAiFollowUp]", err);
    if (!opts.silent) {
      toast.error("Network error — couldn't reach the AI follow-up service.", {
        id: toastId,
      });
    }
    return { sent: false, reason: "Network error" };
  }
}
