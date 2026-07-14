import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "SMS Consent",
  description:
    "LeadHandler.ai SMS consent and communication preferences. Manage your text message notification settings.",
  robots: {
    index: false,
    follow: false,
  },
};

export default function SmsConsentLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
