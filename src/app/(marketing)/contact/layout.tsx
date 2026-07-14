import type { Metadata } from "next";
import { createPageMetadata } from "@/lib/seo";

export const metadata: Metadata = createPageMetadata({
  title: "Contact - Talk to LeadHandler.ai",
  description:
    "Contact LeadHandler.ai to see how AI lead response, qualification, next-step capture, and routing can work for your real estate brokerage.",
  path: "/contact",
  keywords: ["real estate lead conversion demo", "AI lead qualification demo"],
});

export default function ContactLayout({ children }: { children: React.ReactNode }) {
  return children;
}
