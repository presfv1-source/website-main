"use client";

import { useState } from "react";
import { Phone, MessageSquare, CalendarCheck, ArrowRightLeft, BarChart3 } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

interface ShowcaseTab {
  id: string;
  icon: LucideIcon;
  label: string;
  title: string;
  description: string;
  mockup: React.ReactNode;
}

function VoiceCallMockup() {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 shadow-sm">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-blue-50 flex items-center justify-center">
            <Phone className="h-5 w-5 text-blue-600" strokeWidth={1.8} />
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-900">Inbound Call</p>
            <p className="text-[11px] text-slate-400">+1 (512) 555-0182 Â· Zillow Lead</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
          <span className="text-[11px] font-medium text-emerald-600">Live Â· 1:24</span>
        </div>
      </div>
      <div className="space-y-2.5">
        {[
          { speaker: "brokerage", text: "Hi, this is Sunset Realty following up on your inquiry about 742 Oak Lane. Are you interested in speaking with one of our agents about it, or are you still exploring options?" },
          { speaker: "Lead", text: "Yes, I'm interested. Is it still available?" },
          { speaker: "brokerage", text: "It is â€” great question. Are you pre-approved for financing, or still exploring your options?" },
          { speaker: "Lead", text: "Pre-approved up to $425K with First National." },
          { speaker: "brokerage", text: "Perfect. Let me get you connected with Sarah on our team who handles that area. She has availability tomorrow at 2 PM or Thursday at 10 AM â€” which works better?" },
        ].map((msg, i) => (
          <div key={i} className={`flex gap-3 ${msg.speaker === "Lead" ? "flex-row-reverse" : ""}`}>
            <div className={`flex-shrink-0 w-7 h-7 rounded-full flex items-center justify-center text-[9px] font-bold ${msg.speaker !== "Lead" ? "bg-blue-100 text-blue-600" : "bg-slate-100 text-slate-500"}`}>
              {msg.speaker !== "Lead" ? "SR" : "JR"}
            </div>
            <div className={`rounded-xl px-3.5 py-2.5 text-[12px] leading-relaxed max-w-[80%] ${msg.speaker !== "Lead" ? "bg-slate-50 text-slate-700 border border-slate-100" : "bg-blue-50 text-blue-900 border border-blue-100"}`}>
              {msg.text}
            </div>
          </div>
        ))}
      </div>
      <div className="flex items-center gap-3 pt-2 border-t border-slate-100">
        <div className="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden">
          <div className="h-full w-2/3 rounded-full bg-gradient-to-r from-blue-500 to-emerald-500" />
        </div>
        <span className="text-[10px] text-slate-400">Intake progress</span>
      </div>
    </div>
  );
}

function SMSConversationMockup() {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 shadow-sm">
      <div className="flex items-center gap-3 pb-3 border-b border-slate-100">
        <div className="w-8 h-8 rounded-full bg-indigo-100 flex items-center justify-center text-[10px] font-bold text-indigo-600">DK</div>
        <div>
          <p className="text-sm font-semibold text-slate-900">Diana K.</p>
          <p className="text-[10px] text-slate-400">Facebook Ad Â· 12 seconds ago</p>
        </div>
        <span className="ml-auto text-[9px] font-medium text-emerald-600 bg-emerald-50 border border-emerald-100 rounded px-2 py-0.5">Responded in 0:12</span>
      </div>
      {[
        { from: "lead", text: "Hi, I saw your ad for homes in Westlake. We're looking to buy in the next 2-3 months.", time: "3:42 PM" },
        { from: "brokerage", text: "Hi Diana â€” thanks for reaching out! Got it â€” what budget range are you trying to stay in, and do you already have financing lined up?", time: "3:42 PM" },
        { from: "lead", text: "Budget is around $550K, we're pre-approved through Chase.", time: "3:43 PM" },
        { from: "brokerage", text: "That's a solid range for Westlake. Would you like to set up a quick call with one of our agents this week? We have availability Wednesday afternoon or Saturday morning.", time: "3:43 PM" },
        { from: "lead", text: "Saturday morning works!", time: "3:44 PM" },
      ].map((msg, i) => (
        <div key={i} className={`flex flex-col ${msg.from === "brokerage" ? "items-start" : "items-end"}`}>
          <div className={`rounded-2xl px-3.5 py-2 text-[12px] leading-relaxed max-w-[85%] ${msg.from === "brokerage" ? "bg-slate-50 text-slate-700 border border-slate-100 rounded-bl-md" : "bg-blue-600 text-white rounded-br-md"}`}>
            {msg.text}
          </div>
          <span className="text-[9px] text-slate-300 mt-0.5 px-1">{msg.time}</span>
        </div>
      ))}
    </div>
  );
}

function AppointmentMockup() {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 shadow-sm">
      <div className="flex items-center gap-3 pb-3 border-b border-slate-100">
        <div className="w-10 h-10 rounded-full bg-violet-50 flex items-center justify-center">
          <CalendarCheck className="h-5 w-5 text-violet-600" strokeWidth={1.8} />
        </div>
        <div>
          <p className="text-sm font-semibold text-slate-900">Next Step Captured</p>
          <p className="text-[10px] text-slate-400">Captured through intake workflow</p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {[
          { label: "Type", value: "Agent Consultation" },
          { label: "Date", value: "Sat, Mar 22" },
          { label: "Time", value: "10:00 AM" },
          { label: "Property", value: "742 Oak Lane" },
          { label: "Lead", value: "Diana K." },
          { label: "Budget", value: "$550K (Pre-approved)" },
          { label: "Timeline", value: "2-3 months" },
          { label: "Agent", value: "Sarah M." },
        ].map((item) => (
          <div key={item.label} className="rounded-lg bg-slate-50 border border-slate-100 px-3 py-2">
            <p className="text-[9px] font-semibold uppercase tracking-wider text-slate-400">{item.label}</p>
            <p className="text-[13px] font-medium text-slate-700 mt-0.5">{item.value}</p>
          </div>
        ))}
      </div>
      <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-4 py-3 flex items-center gap-3">
        <span className="h-2 w-2 rounded-full bg-emerald-500" />
        <div>
          <p className="text-[12px] font-semibold text-emerald-700">Confirmation sent</p>
          <p className="text-[10px] text-emerald-600/70">Team notified Â· scheduling workflow triggered</p>
        </div>
      </div>
    </div>
  );
}

function RoutingMockup() {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 shadow-sm">
      <div className="flex items-center gap-3 pb-3 border-b border-slate-100">
        <div className="w-10 h-10 rounded-full bg-emerald-50 flex items-center justify-center">
          <ArrowRightLeft className="h-5 w-5 text-emerald-600" strokeWidth={1.8} />
        </div>
        <div>
          <p className="text-sm font-semibold text-slate-900">Routing</p>
          <p className="text-[10px] text-slate-400">Lead qualified Â· Routing based on configured rules</p>
        </div>
      </div>
      <div className="rounded-lg bg-slate-50 border border-slate-100 p-4">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-3">Lead Summary</p>
        <div className="grid grid-cols-2 gap-2 text-[12px]">
          <div><span className="text-slate-400">Name:</span> <span className="text-slate-700 font-medium">James R.</span></div>
          <div><span className="text-slate-400">Readiness:</span> <span className="text-emerald-600 font-medium">High</span></div>
          <div><span className="text-slate-400">Intent:</span> <span className="text-slate-700 font-medium">Buy (60 days)</span></div>
          <div><span className="text-slate-400">Budget:</span> <span className="text-slate-700 font-medium">$425K pre-approved</span></div>
        </div>
      </div>
      <div className="space-y-2">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Routing Decision</p>
        {[
          { agent: "Sarah M.", match: "Area specialist Â· Westlake", status: "Selected", active: true },
          { agent: "Mike T.", match: "Available Â· Round-robin", status: "Backup", active: false },
          { agent: "Lisa R.", match: "At capacity", status: "Skipped", active: false },
        ].map((agent) => (
          <div key={agent.agent} className={`flex items-center justify-between rounded-lg px-3 py-2.5 border ${agent.active ? "bg-emerald-50 border-emerald-200" : "bg-slate-50 border-slate-100"}`}>
            <div className="flex items-center gap-2.5">
              <div className={`w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-bold ${agent.active ? "bg-emerald-100 text-emerald-600" : "bg-slate-100 text-slate-400"}`}>
                {agent.agent.split(" ").map(n => n[0]).join("")}
              </div>
              <div>
                <p className={`text-[12px] font-medium ${agent.active ? "text-slate-900" : "text-slate-400"}`}>{agent.agent}</p>
                <p className="text-[10px] text-slate-400">{agent.match}</p>
              </div>
            </div>
            <span className={`text-[10px] font-semibold rounded px-2 py-0.5 ${agent.active ? "text-emerald-600 bg-emerald-100" : "text-slate-400 bg-slate-100"}`}>
              {agent.status}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function DashboardMockup() {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 shadow-sm">
      <div className="flex items-center justify-between pb-3 border-b border-slate-100">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-cyan-50 flex items-center justify-center">
            <BarChart3 className="h-5 w-5 text-cyan-600" strokeWidth={1.8} />
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-900">Broker Dashboard</p>
            <p className="text-[10px] text-slate-400">This week Â· All sources</p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          <span className="text-[10px] text-emerald-600 font-medium">Live</span>
        </div>
      </div>
      <div className="grid grid-cols-4 gap-2">
        {[
          { label: "Total Leads", value: "127", color: "text-slate-900" },
          { label: "Qualified", value: "89", color: "text-emerald-600" },
          { label: "Next Steps", value: "34", color: "text-blue-600" },
          { label: "Avg Response", value: "0:38", color: "text-violet-600" },
        ].map((stat) => (
          <div key={stat.label} className="rounded-lg bg-slate-50 border border-slate-100 p-3 text-center">
            <p className={`text-xl font-bold ${stat.color} tracking-tight`}>{stat.value}</p>
            <p className="text-[9px] text-slate-400 mt-0.5">{stat.label}</p>
          </div>
        ))}
      </div>
      <div className="space-y-1.5">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Agent Performance</p>
        {[
          { name: "Sarah M.", leads: 42, responded: "91%", avgTime: "0:22", nextSteps: 14 },
          { name: "Mike T.", leads: 38, responded: "84%", avgTime: "0:45", nextSteps: 11 },
          { name: "Lisa R.", leads: 31, responded: "76%", avgTime: "1:12", nextSteps: 7 },
        ].map((agent) => (
          <div key={agent.name} className="flex items-center justify-between rounded-lg bg-slate-50 border border-slate-100 px-3 py-2">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded-full bg-slate-200 flex items-center justify-center text-[9px] font-bold text-slate-500">
                {agent.name.split(" ").map(n => n[0]).join("")}
              </div>
              <span className="text-[12px] font-medium text-slate-700">{agent.name}</span>
            </div>
            <div className="flex items-center gap-4 text-[10px]">
              <span className="text-slate-400">{agent.leads} leads</span>
              <span className="text-emerald-600">{agent.responded}</span>
              <span className="text-slate-400">{agent.avgTime}</span>
              <span className="text-blue-600">{agent.nextSteps} next steps</span>
            </div>
          </div>
        ))}
      </div>
      <div className="rounded-lg bg-slate-50 border border-slate-100 p-3">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-2">ROI by Source</p>
        <div className="space-y-1.5">
          {[
            { source: "Zillow", leads: 52, cost: "$2,400", nextSteps: 18, roi: "14.2x" },
            { source: "Google Ads", leads: 38, cost: "$1,800", nextSteps: 12, roi: "11.8x" },
            { source: "Facebook", leads: 27, cost: "$900", nextSteps: 8, roi: "16.1x" },
          ].map((row) => (
            <div key={row.source} className="flex items-center justify-between text-[11px]">
              <span className="text-slate-600 font-medium w-20">{row.source}</span>
              <span className="text-slate-400">{row.leads} leads</span>
              <span className="text-slate-400">{row.cost}</span>
              <span className="text-blue-600">{row.nextSteps} next steps</span>
              <span className="text-emerald-600 font-semibold">{row.roi}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

const TABS: ShowcaseTab[] = [
  {
    id: "voice",
    icon: Phone,
    label: "Voice Call",
    title: "AI voice that sounds human, qualifies naturally",
    description: "Configured voice workflows help respond to inbound calls immediately, collect intent and readiness, and move the lead toward the right next step before human delay slows things down.",
    mockup: <VoiceCallMockup />,
  },
  {
    id: "sms",
    icon: MessageSquare,
    label: "SMS",
    title: "Intelligent text conversations, not autoresponders",
    description: "Two-way SMS that collects qualification data through natural conversation. The responses are designed to sound like a brokerage assistant, not a bot â€” and the lead gets a response immediately.",
    mockup: <SMSConversationMockup />,
  },
  {
    id: "appointments",
    icon: CalendarCheck,
    label: "Next Steps",
    title: "Interest captured while the lead is still engaged",
    description: "LeadHandler helps convert active interest into a concrete next step, and can support scheduling workflows when configured.",
    mockup: <AppointmentMockup />,
  },
  {
    id: "routing",
    icon: ArrowRightLeft,
    label: "Routing",
    title: "Right lead, right agent, configured by you",
    description: "Qualified leads are routed by rules, round-robin, or broker-only pond mode. Each agent gets a summary, transcript, and clear next action â€” ready to follow up.",
    mockup: <RoutingMockup />,
  },
  {
    id: "dashboard",
    icon: BarChart3,
    label: "Dashboard",
    title: "Clearer operational visibility for broker-owners",
    description: "Broker-owners get a clearer operational view of lead flow, handoffs, team responsiveness, and source performance.",
    mockup: <DashboardMockup />,
  },
];

export function ProductShowcase() {
  const [activeTab, setActiveTab] = useState(0);
  const active = TABS[activeTab];

  return (
    <section
      className="py-24 md:py-32 px-4 sm:px-8 bg-slate-50"
    >
      <div className="mx-auto max-w-[1100px]">
        <div className="text-center mb-12">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-blue-600 mb-4">
            See it in action
          </p>
          <h2
            className="text-3xl sm:text-4xl lg:text-[48px] font-normal tracking-[-0.02em] text-slate-900 max-w-3xl mx-auto leading-[1.08]"
            style={{ fontFamily: "var(--font-instrument-serif, 'Instrument Serif', serif)" }}
          >
            One system, core channels,{" "}
            <span className="text-slate-400">operational control</span>
          </h2>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2 mb-10" role="tablist" aria-label="Product channels">
          {TABS.map((tab, i) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === i}
                id={`tab-${tab.id}`}
                aria-controls={`showcase-panel-${tab.id}`}
                onClick={() => setActiveTab(i)}
                className={cn(
                  "flex items-center gap-2 rounded-lg px-4 py-2.5 text-[13px] font-medium transition-all duration-200",
                  activeTab === i
                    ? "bg-blue-600 text-white shadow-lg shadow-blue-500/20"
                    : "bg-white border border-slate-200 text-slate-500 hover:bg-slate-50 hover:text-slate-700 shadow-sm"
                )}
              >
                <Icon className="h-4 w-4" strokeWidth={1.8} />
                {tab.label}
              </button>
            );
          })}
        </div>

        <div id={`showcase-panel-${active.id}`} role="tabpanel" aria-labelledby={`tab-${active.id}`} className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-start">
          <div className="flex flex-col justify-center py-4">
            <h3 className="text-2xl sm:text-3xl font-semibold text-slate-900 mb-4 tracking-[-0.02em]">
              {active.title}
            </h3>
            <p className="text-[15px] text-slate-500 leading-[1.8] mb-8">
              {active.description}
            </p>
            <div>
              <a
                href="/book"
                className="inline-flex items-center gap-2 text-[14px] font-semibold text-blue-600 hover:text-blue-700 transition-colors duration-200"
              >
                See a live demo
                <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                  <path d="M3 8h10M9 4l4 4-4 4" />
                </svg>
              </a>
            </div>
          </div>
          <div>
            {active.mockup}
          </div>
        </div>
      </div>
    </section>
  );
}
