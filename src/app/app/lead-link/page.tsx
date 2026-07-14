import { redirect } from "next/navigation";
import { leadFullPageHref } from "@/lib/ui/lead-route-paths";

/**
 * Stable external link target used by SMS, email, calendar, and claim flows.
 * It is intentionally viewport-independent: every device reaches the same
 * canonical lead workspace route.
 */
export default async function LeadLinkPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const id = typeof params.id === "string" ? params.id : null;
  if (!id) redirect("/app/leads");

  const extras = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (key === "id" || value === undefined) continue;
    if (Array.isArray(value)) {
      value.forEach((item) => extras.append(key, item));
    } else {
      extras.set(key, value);
    }
  }
  const suffix = extras.toString();
  redirect(`${leadFullPageHref(id)}${suffix ? `?${suffix}` : ""}`);
}
