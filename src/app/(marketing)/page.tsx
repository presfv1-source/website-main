import type { Metadata } from "next";
import { Navbar } from "@/components/marketing/Navbar";
import { HeroSection } from "@/components/marketing/hero-section";
import { TrustStack } from "@/components/marketing/trust-stack";
import { ProblemSection } from "@/components/marketing/ProblemSection";
import { ProductProof } from "@/components/marketing/product-proof";
import { HowItWorks } from "@/components/marketing/HowItWorks";
import { ProductShowcase } from "@/components/marketing/ProductShowcase";
import { RoiCalculator } from "@/components/marketing/roi-calculator";
import { ObjectionSection } from "@/components/marketing/ObjectionSection";
import { PricingPreview } from "@/components/marketing/pricing-preview";
import { FinalCta } from "@/components/marketing/final-cta";
import { Footer } from "@/components/marketing/Footer";
import { FadeUp } from "@/components/marketing/FadeUp";
import { SoftwareApplicationJsonLd, FAQJsonLd, LeadConversionServiceJsonLd } from "@/components/JsonLd";
import { createPageMetadata } from "@/lib/seo";

export const metadata: Metadata = createPageMetadata({
  title: "AI Lead Operations for Real Estate Brokerages",
  description:
    "LeadHandler responds to online real estate leads by AI voice and SMS, qualifies prospects, captures the next step, and routes qualified leads to the right agent.",
  path: "/",
  keywords: ["AI real estate ISA", "real estate lead operating system"],
});

const homepageFaqs = [
  {
    question: "How fast does LeadHandler respond to leads?",
    answer: "LeadHandler targets a response time of under 60 seconds. When a new lead comes in from Zillow, Realtor.com, Google Ads, or any other source, the system initiates contact via voice call and SMS almost immediately.",
  },
  {
    question: "Does LeadHandler replace my CRM?",
    answer: "No. LeadHandler works alongside your existing CRM (Follow Up Boss, kvCORE, etc.) as the front-end operations layer. It handles first response, qualification, and next-step capture, then passes qualified leads into your CRM with full context.",
  },
  {
    question: "What happens after LeadHandler qualifies a lead?",
    answer: "After qualification, LeadHandler captures the next step - typically scheduling a consultation or callback with one of your agents. The qualified lead is then routed to the appropriate agent based on your configured rules.",
  },
  {
    question: "How is LeadHandler different from hiring an ISA?",
    answer: "A human ISA costs $40,000-60,000 per year, works limited hours, and requires management. LeadHandler operates 24/7 for $23,964 per year, never misses a lead, and handles both voice and SMS response simultaneously.",
  },
  {
    question: "What lead sources does LeadHandler work with?",
    answer: "LeadHandler integrates with major real estate lead sources including Zillow, Realtor.com, Google Ads, Facebook Ads, and your brokerage website. Leads from any source that can send a webhook or email notification can be processed.",
  },
];

export default function MarketingHomePage() {
  return (
    <div className="min-h-screen flex flex-col bg-white overflow-x-hidden">
      <SoftwareApplicationJsonLd />
      <LeadConversionServiceJsonLd />
      <FAQJsonLd faqs={homepageFaqs} />
      <Navbar />
      <main>
        <HeroSection />
        <TrustStack />
        <FadeUp>
          <ProblemSection />
        </FadeUp>
        <FadeUp>
          <ProductProof />
        </FadeUp>
        <FadeUp>
          <HowItWorks />
        </FadeUp>
        <FadeUp>
          <ProductShowcase />
        </FadeUp>
        <FadeUp>
          <RoiCalculator />
        </FadeUp>
        <FadeUp>
          <ObjectionSection />
        </FadeUp>
        <FadeUp>
          <PricingPreview />
        </FadeUp>
        <FadeUp>
          <FinalCta />
        </FadeUp>
        <Footer />
      </main>
    </div>
  );
}
