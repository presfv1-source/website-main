"use client";

import Link from "next/link";
import { Check, ArrowRight } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { PRICING_PLANS, PRICING_COMPARISON, SEAT_PRICING } from "@/lib/marketingContent";

export function PricingSection() {
  return (
    <div className="w-full space-y-8">
      <div className="grid gap-6 md:grid-cols-2">
        {PRICING_PLANS.map((plan) => (
          <Card
            key={plan.name}
            className={cn(
              "flex flex-col",
              plan.primary && "border-2 border-primary shadow-md"
            )}
          >
            <CardHeader>
              {plan.badge && (
                <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary w-fit">
                  {plan.badge}
                </span>
              )}
              <CardTitle className={cn(plan.badge ? "mt-2" : "mt-0")}>
                {plan.name}
              </CardTitle>
              <p className="text-2xl sm:text-3xl font-bold text-foreground">
                {plan.price != null ? `$${plan.price.toLocaleString()}` : "Custom"}
                <span className="text-base font-normal text-muted-foreground">
                  {plan.period}
                </span>
              </p>
              {plan.id === "pro" && (
                <p className="text-xs text-muted-foreground">
                  {SEAT_PRICING.includedSeats} agents included · ${SEAT_PRICING.perAdditionalSeatFee}/mo per additional
                </p>
              )}
              <p className="text-sm text-muted-foreground">{plan.description}</p>
            </CardHeader>
            <CardContent className="flex-1 flex flex-col">
              <ul className="space-y-3 text-sm text-foreground">
                {plan.features.map((f) => (
                  <li key={f} className="flex items-center gap-2">
                    <Check className="size-4 shrink-0 text-primary" aria-hidden />
                    {f}
                  </li>
                ))}
              </ul>
              <Link
                href={plan.href}
                className={cn(
                  "mt-6 flex w-full items-center justify-center gap-2 rounded-lg py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 min-h-[44px]",
                  plan.primary
                    ? "bg-primary text-primary-foreground hover:bg-primary/90"
                    : "border border-border bg-background hover:bg-muted text-foreground"
                )}
              >
                {plan.cta}
                <ArrowRight className="size-4" aria-hidden />
              </Link>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Plan comparison</CardTitle>
          <p className="text-sm text-muted-foreground">
            LeadHandler Pro vs Enterprise
          </p>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto -mx-1">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[40%]">Feature</TableHead>
                  <TableHead className="text-center">Pro ${SEAT_PRICING.baseFee.toLocaleString()}/mo</TableHead>
                  <TableHead className="text-center">Enterprise</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {PRICING_COMPARISON.map((row) => (
                  <TableRow key={row.feature}>
                    <TableCell className="font-medium">{row.feature}</TableCell>
                    <TableCell className="text-center text-muted-foreground">
                      {row.pro}
                    </TableCell>
                    <TableCell className="text-center text-muted-foreground">
                      {row.enterprise}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
