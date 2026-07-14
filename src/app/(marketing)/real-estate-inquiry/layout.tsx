import type { Metadata } from "next";
import { createPageMetadata } from "@/lib/seo";

export const metadata: Metadata = createPageMetadata({
  title: "Real Estate Inquiry - Get a Custom Demo",
  description:
    "Tell us about your brokerage and lead sources. We will prepare a tailored demo of LeadHandler.ai's AI lead response, qualification, next-step capture, and routing.",
  path: "/real-estate-inquiry",
  keywords: ["real estate inquiry form", "brokerage lead response demo"],
});

export default function RealEstateInquiryLayout({ children }: { children: React.ReactNode }) {
  return children;
}
