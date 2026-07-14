import { SEAT_PRICING } from "@/lib/marketingContent";
import {
  DEFAULT_SEO_DESCRIPTION,
  SITE_NAME,
  SITE_URL,
  absoluteUrl,
} from "@/lib/seo";

export function OrganizationJsonLd() {
  const data = {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": `${SITE_URL}/#organization`,
    name: SITE_NAME,
    legalName: "LeadHandler LLC",
    url: SITE_URL,
    logo: {
      "@type": "ImageObject",
      url: absoluteUrl("/icon-512x512.png"),
      width: 512,
      height: 512,
    },
    description:
      "AI lead conversion system for real estate brokerages. LeadHandler contacts inbound leads, qualifies prospects, captures a concrete next step, routes qualified leads, and gives brokers visibility into follow-up.",
    foundingDate: "2025",
    areaServed: {
      "@type": "Country",
      name: "United States",
    },
    address: {
      "@type": "PostalAddress",
      addressLocality: "Houston",
      addressRegion: "TX",
      addressCountry: "US",
    },
    knowsAbout: [
      "real estate lead response",
      "speed to lead",
      "AI lead qualification",
      "real estate brokerage operations",
      "lead routing",
      "SMS compliance",
    ],
    sameAs: [],
    contactPoint: {
      "@type": "ContactPoint",
      contactType: "sales",
      email: "support@leadhandler.ai",
      url: absoluteUrl("/contact"),
      availableLanguage: "English",
    },
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }}
    />
  );
}

export function WebSiteJsonLd() {
  const data = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `${SITE_URL}/#website`,
    name: SITE_NAME,
    url: SITE_URL,
    description: DEFAULT_SEO_DESCRIPTION,
    inLanguage: "en-US",
    publisher: {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
    },
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }}
    />
  );
}

export function SoftwareApplicationJsonLd() {
  const data = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    "@id": `${SITE_URL}/#software`,
    name: SITE_NAME,
    url: SITE_URL,
    image: absoluteUrl("/opengraph-image"),
    applicationCategory: "BusinessApplication",
    applicationSubCategory: "Real estate lead conversion software",
    operatingSystem: "Web",
    description:
      "AI lead operations software for real estate brokerages. LeadHandler handles first response by voice and SMS, qualification, committed next-step capture, routing, follow-up visibility, and broker accountability.",
    audience: {
      "@type": "Audience",
      audienceType: "Real estate brokerages and teams",
      geographicArea: {
        "@type": "Country",
        name: "United States",
      },
    },
    brand: {
      "@type": "Brand",
      name: SITE_NAME,
    },
    provider: {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
    },
    featureList: [
      "AI voice and SMS lead response",
      "Structured real estate lead qualification",
      "Committed callback and next-step capture",
      "Agent routing and escalation workflows",
      "Broker dashboard visibility",
      "Lead source and follow-up reporting",
    ],
    offers: {
      "@type": "Offer",
      url: absoluteUrl("/pricing"),
      price: String(SEAT_PRICING.baseFee),
      priceCurrency: "USD",
      priceValidUntil: "2027-12-31",
      availability: "https://schema.org/InStock",
      eligibleQuantity: {
        "@type": "QuantitativeValue",
        minValue: SEAT_PRICING.includedSeats,
        unitText: "agent seats included",
      },
    },
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }}
    />
  );
}

export function LeadConversionServiceJsonLd() {
  const data = {
    "@context": "https://schema.org",
    "@type": "Service",
    "@id": `${SITE_URL}/#lead-conversion-service`,
    name: "AI lead conversion system for real estate brokerages",
    serviceType: "Real estate lead response, qualification, routing, and follow-up",
    url: SITE_URL,
    provider: {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
    },
    areaServed: {
      "@type": "Country",
      name: "United States",
    },
    audience: {
      "@type": "Audience",
      audienceType: "Real estate brokerages and teams",
    },
    description: DEFAULT_SEO_DESCRIPTION,
    hasOfferCatalog: {
      "@type": "OfferCatalog",
      name: "LeadHandler brokerage plans",
      itemListElement: [
        {
          "@type": "Offer",
          name: "LeadHandler Pro",
          url: absoluteUrl("/pricing"),
          price: String(SEAT_PRICING.baseFee),
          priceCurrency: "USD",
          availability: "https://schema.org/InStock",
        },
        {
          "@type": "Offer",
          name: "LeadHandler Enterprise",
          url: absoluteUrl("/contact"),
          priceSpecification: {
            "@type": "PriceSpecification",
            priceCurrency: "USD",
            description: "Custom brokerage pricing",
          },
          availability: "https://schema.org/InStock",
        },
      ],
    },
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }}
    />
  );
}

export function FAQJsonLd({
  faqs,
}: {
  faqs: { question: string; answer: string }[];
}) {
  const data = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((faq) => ({
      "@type": "Question",
      name: faq.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: faq.answer,
      },
    })),
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }}
    />
  );
}

export function BreadcrumbJsonLd({
  items,
}: {
  items: { name: string; url: string }[];
}) {
  const data = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: item.url,
    })),
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }}
    />
  );
}
