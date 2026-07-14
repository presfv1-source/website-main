import type { Metadata } from "next";
import { ClaimTokenClient } from "./ClaimTokenClient";
import { NO_INDEX_ROBOTS } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Claim Lead",
  robots: NO_INDEX_ROBOTS,
};

export default async function ClaimTokenPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <ClaimTokenClient token={token} />;
}
