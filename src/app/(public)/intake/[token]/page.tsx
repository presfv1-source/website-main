import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { brokerages } from "@/lib/db/schema";
import { IntakeFormClient } from "./IntakeFormClient";
import { NO_INDEX_ROBOTS } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Lead Intake",
  robots: NO_INDEX_ROBOTS,
};

export default async function PublicIntakePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const [brokerage] = await db
    .select({
      name: brokerages.name,
      subscriptionStatus: brokerages.subscriptionStatus,
    })
    .from(brokerages)
    .where(eq(brokerages.publicIntakeToken, token.toUpperCase()))
    .limit(1);

  if (!brokerage || brokerage.subscriptionStatus === "inactive" || brokerage.subscriptionStatus === "canceled") {
    notFound();
  }

  return (
    <main className="min-h-screen bg-slate-100 px-4 py-8 text-slate-950">
      <div className="mx-auto max-w-xl">
        <div className="mb-6">
          <p className="text-sm font-medium text-slate-500">{brokerage.name}</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">Tell us what you need</h1>
          <p className="mt-2 text-sm text-slate-600">
            Share a few details and the team will help move you to the right next step.
          </p>
        </div>
        <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <IntakeFormClient token={token.toUpperCase()} brokerageName={brokerage.name} />
        </section>
      </div>
    </main>
  );
}
