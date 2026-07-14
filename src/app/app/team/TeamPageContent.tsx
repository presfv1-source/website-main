"use client";

import type { Agent } from "@/lib/types";
import { PageHeader } from "@/components/app/PageHeader";
import { AgentsPageContent } from "../agents/AgentsPageContent";
import { RoutingPageContent } from "../routing/RoutingPageContent";

interface TeamPageContentProps {
  // Kept for compatibility with the server wrapper / old deep links
  // (/app/agents and /app/routing redirect here with ?tab=). The page no
  // longer uses tabs, so the value is intentionally ignored.
  initialTab?: "agents" | "routing";
  isOwner: boolean;
  isDemo: boolean;
  dbFetchError: boolean;
  hasBrokerage: boolean;
  agentsForAgentsTab: Agent[];
  agentsForRoutingTab: Agent[];
  showEmptyState: boolean;
}

/**
 * Combined Team surface = Agents + Lead Routing on ONE page.
 *
 * Previously these were two sub-tabs; now they are two stacked sections of a
 * single coherent page: "How new leads are assigned" (routing policy) on top,
 * then "Your team" (the agent roster + management) below. Both child
 * components render in `embedded` mode so they drop their own page chrome and
 * the page has a single "Team" title.
 */
export function TeamPageContent({
  isOwner,
  isDemo,
  dbFetchError,
  hasBrokerage,
  agentsForAgentsTab,
  agentsForRoutingTab,
  showEmptyState,
}: TeamPageContentProps) {
  return (
    <div className="space-y-8 sm:space-y-10">
      <PageHeader
        title="Team"
        subtitle="Your agents and how new leads reach them."
      />

      {/* Section 1 — how new leads are assigned (modes, AI follow-up, rules,
          rotation order, fallback). */}
      <section id="routing" className="scroll-mt-6">
        <RoutingPageContent
          embedded
          agents={agentsForRoutingTab}
          demoEnabled={isDemo}
          dbFetchError={dbFetchError}
          hasBrokerage={hasBrokerage}
        />
      </section>

      <div className="border-t border-border" />

      {/* Section 2 — your team: roster, availability, capacity, per-agent
          drawer, invite/remove. */}
      <section id="agents" className="scroll-mt-6">
        <AgentsPageContent
          embedded
          agents={agentsForAgentsTab}
          dbFetchError={dbFetchError}
          showEmptyState={showEmptyState}
          isDemo={isDemo}
          isOwner={isOwner}
        />
      </section>
    </div>
  );
}
