import type { Metadata } from "next";
import { createPageMetadata } from "@/lib/seo";

export const metadata: Metadata = createPageMetadata({
  title: "Features - AI Lead Response, Qualification & Routing",
  description:
    "See how LeadHandler.ai responds to online real estate leads with AI voice and SMS, qualifies prospects, captures the next step, and routes them to the right agent.",
  path: "/features",
  keywords: ["AI lead response", "real estate lead routing software"],
});

export default function FeaturesLayout({ children }: { children: React.ReactNode }) {
  return children;
}
