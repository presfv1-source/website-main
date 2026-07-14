import type { Metadata } from "next";
import { createPageMetadata } from "@/lib/seo";

export const metadata: Metadata = createPageMetadata({
  title: "Book a Demo",
  description:
    "Book a live LeadHandler demo and see how AI voice and SMS answer, qualify, commit, and route online real estate leads for your brokerage.",
  path: "/book",
  keywords: ["book real estate AI demo", "LeadHandler demo"],
});

export default function BookLayout({ children }: { children: React.ReactNode }) {
  return children;
}
