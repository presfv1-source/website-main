import type { Metadata } from "next";
import { createPageMetadata } from "@/lib/seo";

export const metadata: Metadata = createPageMetadata({
  title: "How We Qualify Leads - The 4 W's of Real Estate Intent",
  description:
    "See how LeadHandler.ai qualifies real estate leads on intent, location, timeline, budget, financing, and agent status before capturing a concrete next step.",
  path: "/how-we-qualify",
  keywords: ["real estate lead qualification", "AI lead qualification real estate"],
});

export default function HowWeQualifyLayout({ children }: { children: React.ReactNode }) {
  return children;
}
