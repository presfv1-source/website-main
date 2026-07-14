"use client";

import {
  DollarSign,
  Building2,
  Users,
  TrendingUp,
  Clock,
  AlertTriangle,
  CheckCircle2,
  Zap,
} from "lucide-react";
import { StatCard } from "./helpers";

interface OverviewData {
  totalMrr: number;
  payingAccounts: number;
  essentialsCount: number;
  proCount: number;
  activeBrokerages: number;
  trialingBrokerages: number;
  inactiveBrokerages: number;
  totalLeadsAllTime: number;
  leadsThisWeek: number;
  qualifiedThisWeek: number;
  qualificationRate: number;
}

interface BusinessOverviewProps {
  overview: OverviewData;
}

export function BusinessOverview({ overview }: BusinessOverviewProps) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
      <StatCard
        label="Total MRR"
        value={`$${overview.totalMrr.toLocaleString()}`}
        subtitle={`${overview.payingAccounts} paying account${overview.payingAccounts !== 1 ? "s" : ""}`}
        icon={DollarSign}
        color="emerald"
      />
      <StatCard
        label="Active Brokerages"
        value={overview.activeBrokerages}
        subtitle={`${overview.essentialsCount} Legacy, ${overview.proCount} Pro`}
        icon={Building2}
        color="blue"
      />
      <StatCard
        label="All Time Leads"
        value={overview.totalLeadsAllTime.toLocaleString()}
        icon={Users}
        color="purple"
      />
      <StatCard
        label="Leads This Week"
        value={overview.leadsThisWeek}
        icon={TrendingUp}
        color="blue"
      />
      <StatCard
        label="Qualified This Week"
        value={overview.qualifiedThisWeek}
        icon={CheckCircle2}
        color="emerald"
      />
      <StatCard
        label="Qualification Rate"
        value={`${overview.qualificationRate}%`}
        subtitle="all time"
        icon={Zap}
        color="purple"
      />
      <StatCard
        label="Trial Accounts"
        value={overview.trialingBrokerages}
        icon={Clock}
        color="amber"
      />
      <StatCard
        label="Churned / Inactive"
        value={overview.inactiveBrokerages}
        icon={AlertTriangle}
        color="red"
      />
    </div>
  );
}
