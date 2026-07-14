"use client";

import { cn } from "@/lib/utils";

const CONVERSATION = [
  {
    from: "lead",
    text: "Hi! I saw the sign on Oak Lane, is it still available?",
    time: "2:14 PM",
  },
  {
    from: "brokerage",
    text: "Hi James! Yes, 742 Oak Lane is still available. Are you looking to buy in the next few months, or just exploring?",
    time: "2:14 PM",
    label: "First response: 0:38",
  },
  {
    from: "lead",
    text: "Looking to buy soon, probably within 60 days",
    time: "2:15 PM",
  },
  {
    from: "brokerage",
    text: "Great timeline! Do you already have a pre-approval or are you still working with a lender?",
    time: "2:15 PM",
  },
  {
    from: "lead",
    text: "Pre-approved up to $425K with First National",
    time: "2:16 PM",
  },
];

const SCORE_ITEMS = [
  { label: "Timeline", value: "0–60 days", filled: 4, total: 4 },
  { label: "Financing", value: "Pre-approved", filled: 4, total: 4 },
  { label: "Budget", value: "$425K", filled: 3, total: 4 },
  { label: "Intent", value: "Strong", filled: 4, total: 4 },
];

const INBOX_ROWS = [
  {
    initials: "JR",
    avatarClass: "bg-blue-100 text-blue-700",
    name: "James R.",
    status: "Qualified",
    statusClass: "text-green-400 bg-green-500/10",
    score: 88,
    time: "0:42 ago",
    active: true,
  },
  {
    initials: "DK",
    avatarClass: "bg-emerald-100 text-emerald-700",
    name: "Diana K.",
    status: "Qualifying",
    statusClass: "text-blue-400 bg-blue-500/10",
    score: 64,
    time: "3m ago",
    active: false,
  },
  {
    initials: "RT",
    avatarClass: "bg-purple-100 text-purple-700",
    name: "Ray T.",
    status: "New",
    statusClass: "text-amber-400 bg-amber-500/10",
    score: null,
    time: "11m ago",
    active: false,
  },
];

function ScoreBar({ filled, total }: { filled: number; total: number }) {
  return (
    <div className="flex gap-0.5">
      {Array.from({ length: total }).map((_, i) => (
        <div
          key={i}
          className={cn(
            "h-1.5 w-3 rounded-full",
            i < filled ? "bg-green-400" : "bg-white/10"
          )}
        />
      ))}
    </div>
  );
}

export function DashboardMockup() {
  return (
    <div className="bg-[#1a1a2e] rounded-2xl shadow-[0_25px_60px_-12px_rgba(0,0,0,0.5),0_0_40px_-8px_rgba(37,99,235,0.15)] border border-white/[0.08] overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-2.5 border-b border-white/[0.06] bg-[#12121e]">
        <span className="w-3 h-3 rounded-full bg-[#ff5f57]" aria-hidden />
        <span className="w-3 h-3 rounded-full bg-[#febc2e]" aria-hidden />
        <span className="w-3 h-3 rounded-full bg-[#28c840]" aria-hidden />
        <span className="text-white/30 text-xs mx-auto font-sans tracking-wide">
          leadhandler.ai/dashboard
        </span>
      </div>

      <div className="flex min-h-[380px] sm:min-h-[420px]">
        <div className="w-48 border-r border-white/[0.06] bg-[#141425] shrink-0 hidden sm:block">
          <div className="px-3 py-2.5 text-[10px] font-semibold text-white/40 uppercase tracking-wider border-b border-white/[0.06] flex items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-green-500" aria-hidden />
            Inbox
            <span className="text-[9px] font-medium normal-case text-green-400 bg-green-500/10 rounded px-1.5 py-0.5">
              3 active
            </span>
          </div>
          <div>
            {INBOX_ROWS.map((row) => (
              <div
                key={row.name}
                className={cn(
                  "px-3 py-2.5 border-b border-white/[0.04] transition-colors cursor-default",
                  row.active && "border-l-2 border-l-blue-500 bg-blue-500/[0.06]"
                )}
              >
                <div className="flex items-center gap-2">
                  <div
                    className={cn(
                      "w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0",
                      row.avatarClass
                    )}
                  >
                    {row.initials}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-white/90 truncate">
                        {row.name}
                      </span>
                      {row.score !== null && (
                        <span className="text-[10px] font-bold text-white/60">
                          {row.score}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between mt-0.5">
                      <span
                        className={cn(
                          "text-[9px] font-medium rounded px-1 py-0.5",
                          row.statusClass
                        )}
                      >
                        {row.status}
                      </span>
                      <span className="text-[9px] text-white/25">{row.time}</span>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className="px-3 py-2 mt-1">
            <div className="bg-green-500/10 rounded-lg px-2.5 py-2 text-[10px] text-green-400 flex items-center gap-1.5 border border-green-500/20">
              <span
                className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse shrink-0"
                aria-hidden
              />
              3 agents online
            </div>
          </div>
        </div>

        <div className="flex-1 bg-[#0f0f1e] flex flex-col min-w-0">
          <div className="px-4 py-2.5 border-b border-white/[0.06] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-full bg-blue-100 flex items-center justify-center text-[10px] font-bold text-blue-700">
                JR
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium text-white/90">James R.</span>
                  <span className="text-[9px] font-medium text-green-400 bg-green-500/10 rounded px-1.5 py-0.5">
                    Readiness: High
                  </span>
                </div>
                <span className="text-[10px] text-white/30">Listing #4821 · Oak Lane</span>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-[9px] text-white/30 hidden sm:inline">Route to</span>
              <span className="text-[10px] font-medium text-blue-400 bg-blue-500/10 rounded px-2 py-1">
                → Sarah M.
              </span>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
            {CONVERSATION.map((msg, i) => (
              <div
                key={i}
                className={cn(
                  "flex flex-col max-w-[85%]",
                  msg.from === "brokerage" ? "items-start" : "items-end ml-auto"
                )}
              >
                <div
                  className={cn(
                    "rounded-2xl px-3.5 py-2 text-xs leading-relaxed",
                    msg.from === "brokerage"
                      ? "bg-white/[0.06] text-white/80 rounded-bl-md"
                      : "bg-blue-600/30 text-white/90 rounded-br-md"
                  )}
                >
                  {msg.text}
                </div>
                <div className="flex items-center gap-2 mt-0.5 px-1">
                  <span className="text-[9px] text-white/20">{msg.time}</span>
                  {"label" in msg && msg.label && (
                    <span className="text-[9px] text-green-400/70">{msg.label}</span>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="px-4 py-2.5 border-t border-white/[0.06] bg-[#141425]/50">
            <div className="flex items-center gap-3">
              <div className="flex-1">
                <div className="text-[10px] font-semibold text-white/30 uppercase tracking-wide mb-1.5">
                  Lead Qualification
                </div>
                <div className="grid grid-cols-2 gap-x-4 gap-y-1">
                  {SCORE_ITEMS.map((item) => (
                    <div key={item.label} className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[10px] text-white/40">{item.label}</span>
                        <span className="text-[10px] text-white/70 font-medium truncate">
                          {item.value}
                        </span>
                      </div>
                      <ScoreBar filled={item.filled} total={item.total} />
                    </div>
                  ))}
                </div>
              </div>
              <div className="shrink-0 flex flex-col items-center gap-1 pl-3 border-l border-white/[0.06]">
                <div className="text-2xl font-bold text-green-400">88</div>
                <div className="text-[9px] text-green-400/70 font-medium uppercase tracking-wide">
                  Qualified
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
