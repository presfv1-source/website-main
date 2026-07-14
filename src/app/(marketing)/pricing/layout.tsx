import type { Metadata } from "next";
import { FAQJsonLd } from "@/components/JsonLd";
import { SEAT_PRICING } from "@/lib/marketingContent";
import { createPageMetadata } from "@/lib/seo";

export const metadata: Metadata = createPageMetadata({
  title: "Pricing - Simple Per-Seat Plans for Brokerages",
  description:
    "Transparent brokerage pricing for LeadHandler.ai. Includes AI voice and SMS lead response, qualification, next-step capture, routing, dashboard visibility, and follow-up workflows.",
  path: "/pricing",
  keywords: ["real estate ISA pricing", "real estate AI software pricing"],
});

const pricingFaqs = [
  {
    question: "What is included in the LeadHandler Pro plan?",
    answer:
      "LeadHandler Pro includes AI voice and SMS lead response, structured qualification, next-step capture, routing workflows, broker dashboard visibility, follow-up sequences, and five included agent seats.",
  },
  {
    question: "How much does LeadHandler cost?",
    answer: `LeadHandler Pro starts at $${SEAT_PRICING.baseFee.toLocaleString()}/month and includes ${SEAT_PRICING.includedSeats} agent seats. Additional agents are $${SEAT_PRICING.perAdditionalSeatFee}/month each.`,
  },
  {
    question: "Is pricing based on lead volume?",
    answer:
      "Pricing is primarily based on agent seats, not lead volume. High-volume or multi-office brokerages can contact sales for custom terms.",
  },
];

export default function PricingLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <FAQJsonLd faqs={pricingFaqs} />
      {children}
    </>
  );
}
