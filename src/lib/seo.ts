import type { Metadata } from "next";

export const SITE_NAME = "LeadHandler.ai";
export const SITE_URL =
  process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") || "https://leadhandler.ai";

export const DEFAULT_SEO_TITLE =
  "LeadHandler.ai | AI Lead Operations for Real Estate Brokerages";
export const DEFAULT_SEO_DESCRIPTION =
  "LeadHandler is the AI lead conversion system for real estate brokerages. It responds to online leads by voice and SMS, qualifies prospects, captures the next step, and routes qualified leads to the right agent.";

export const SEO_OG_IMAGE = {
  url: "/opengraph-image",
  width: 1200,
  height: 630,
  alt: "LeadHandler.ai - AI lead operations for real estate brokerages",
} as const;

export const SEO_KEYWORDS = [
  "real estate lead response",
  "AI lead qualification",
  "real estate lead conversion system",
  "real estate ISA alternative",
  "speed to lead real estate",
  "real estate brokerage software",
  "AI voice calling real estate",
  "AI SMS for real estate",
  "real estate lead routing",
  "real estate lead follow up",
  "brokerage lead management",
  "Zillow lead response",
] as const;

export const INDEX_ROBOTS: Metadata["robots"] = {
  index: true,
  follow: true,
  googleBot: {
    index: true,
    follow: true,
    "max-video-preview": -1,
    "max-image-preview": "large",
    "max-snippet": -1,
  },
};

export const NO_INDEX_ROBOTS: Metadata["robots"] = {
  index: false,
  follow: false,
  googleBot: {
    index: false,
    follow: false,
    noarchive: true,
    nosnippet: true,
  },
};

export function absoluteUrl(path = "/") {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${SITE_URL}${normalizedPath}`;
}

export function createPageMetadata({
  title,
  description,
  path,
  keywords = [],
  noIndex = false,
}: {
  title: string;
  description: string;
  path: string;
  keywords?: string[];
  noIndex?: boolean;
}): Metadata {
  return {
    title,
    description,
    alternates: {
      canonical: path,
    },
    keywords: [...SEO_KEYWORDS, ...keywords],
    openGraph: {
      title: `${title} | ${SITE_NAME}`,
      description,
      url: path,
      siteName: SITE_NAME,
      type: "website",
      locale: "en_US",
      images: [SEO_OG_IMAGE],
    },
    twitter: {
      card: "summary_large_image",
      title: `${title} | ${SITE_NAME}`,
      description,
      images: [SEO_OG_IMAGE.url],
    },
    robots: noIndex ? NO_INDEX_ROBOTS : INDEX_ROBOTS,
  };
}
