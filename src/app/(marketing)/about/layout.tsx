import type { Metadata } from "next";
import { createPageMetadata } from "@/lib/seo";

export const metadata: Metadata = createPageMetadata({
  title: "About - Built for Real Estate Brokerages",
  description:
    "LeadHandler.ai builds AI lead conversion infrastructure for real estate brokerages. Learn about our approach to speed-to-lead, qualification, committed next steps, and agent handoff.",
  path: "/about",
  keywords: ["real estate lead conversion company", "AI lead operations real estate"],
});

export default function AboutLayout({ children }: { children: React.ReactNode }) {
  return children;
}
