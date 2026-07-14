import type { Metadata, Viewport } from "next";
import { ClerkProvider } from "@clerk/nextjs";
import { Sora, Inter } from "next/font/google";
import { Toaster } from "sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ClerkSafeProvider } from "@/components/providers/ClerkSafeProvider";
import { OrganizationJsonLd, WebSiteJsonLd } from "@/components/JsonLd";
import {
  DEFAULT_SEO_DESCRIPTION,
  DEFAULT_SEO_TITLE,
  INDEX_ROBOTS,
  SEO_KEYWORDS,
  SEO_OG_IMAGE,
  SITE_NAME,
  SITE_URL,
} from "@/lib/seo";
import "./globals.css";

const sora = Sora({
  subsets: ["latin"],
  variable: "--font-sora",
  display: "swap",
  weight: ["400", "500", "600", "700", "800"],
});

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: DEFAULT_SEO_TITLE,
    template: "%s | LeadHandler.ai",
  },
  description: DEFAULT_SEO_DESCRIPTION,
  metadataBase: new URL(SITE_URL),
  applicationName: SITE_NAME,
  category: "real estate software",
  referrer: "origin-when-cross-origin",
  manifest: "/manifest.json",
  alternates: {
    canonical: "/",
  },
  keywords: [...SEO_KEYWORDS],
  authors: [{ name: "LeadHandler.ai" }],
  creator: "LeadHandler.ai",
  publisher: "LeadHandler.ai",
  openGraph: {
    title: DEFAULT_SEO_TITLE,
    description: DEFAULT_SEO_DESCRIPTION,
    url: "/",
    siteName: SITE_NAME,
    type: "website",
    locale: "en_US",
    images: [SEO_OG_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: DEFAULT_SEO_TITLE,
    description: DEFAULT_SEO_DESCRIPTION,
    images: [SEO_OG_IMAGE.url],
  },
  icons: {
    icon: [{ url: "/favicon.svg", type: "image/svg+xml" }],
    apple: [{ url: "/icon-192x192.png", sizes: "192x192", type: "image/png" }],
  },
  robots: INDEX_ROBOTS,
  formatDetection: {
    telephone: false,
    email: false,
    address: false,
  },
};

export function generateViewport(): Viewport {
  return {
    themeColor: "#111111",
    width: "device-width",
    initialScale: 1,
    viewportFit: "cover",
  };
}

const rawClerkPublishableKey = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.trim();
const isPlaceholderClerkKey =
  rawClerkPublishableKey === "pk_test_dummy" ||
  rawClerkPublishableKey === "pk_live_dummy" ||
  rawClerkPublishableKey?.toLowerCase().includes("dummy") === true;
const clerkPublishableKey =
  rawClerkPublishableKey && !isPlaceholderClerkKey
    ? rawClerkPublishableKey
    : undefined;
if (!clerkPublishableKey && process.env.NODE_ENV === "production") {
  throw new Error(
    "Missing or placeholder NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY – required in production."
  );
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const clerkAvailable = !!clerkPublishableKey;

  const content = (
    <html lang="en" suppressHydrationWarning className={`${sora.variable} ${inter.variable}`}>
      <head>
        <link rel="manifest" href="/manifest.json" />
        <meta name="theme-color" content="#111111" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <link rel="apple-touch-icon" href="/icon-192x192.png" />
      </head>
      <body className="font-sans antialiased">
        <OrganizationJsonLd />
        <WebSiteJsonLd />
        <script
          dangerouslySetInnerHTML={{
            __html: `if('serviceWorker' in navigator){window.addEventListener('load',function(){navigator.serviceWorker.register('/sw.js')})}`
          }}
        />
        <ClerkSafeProvider clerkAvailable={clerkAvailable}>
          <TooltipProvider>
            {children}
            <Toaster position="top-center" richColors />
          </TooltipProvider>
        </ClerkSafeProvider>
      </body>
    </html>
  );

  if (clerkAvailable) {
    return <ClerkProvider publishableKey={clerkPublishableKey}>{content}</ClerkProvider>;
  }
  return content;
}
