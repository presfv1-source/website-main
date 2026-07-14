"use client";

import { useState, useEffect } from "react";
import { useParams } from "next/navigation";
import { MessageSquare, ArrowLeft, Phone, User } from "lucide-react";
import Link from "next/link";

interface TranscriptMessage {
  id: string;
  direction: "inbound" | "outbound";
  body: string;
  createdAt: string;
  isAiGenerated?: boolean;
}

interface TranscriptData {
  leadName: string;
  leadPhone: string;
  score: number;
  status: string;
  source: string;
  messages: TranscriptMessage[];
  bullets: string[];
}

export default function TranscriptPage() {
  const params = useParams();
  const leadId = params.leadId as string;
  const [data, setData] = useState<TranscriptData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`/api/transcript/${leadId}`, { credentials: "include" })
      .then((r) => r.json())
      .then((d) => setData(d.data ?? null))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [leadId]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#fafafa] flex items-center justify-center">
        <div className="w-6 h-6 border-2 border-[#e0e0e0] border-t-[#333] rounded-full animate-spin" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="min-h-screen bg-[#fafafa] flex items-center justify-center">
        <div className="text-center">
          <p className="text-[#888] text-sm">Transcript not found</p>
          <Link href="/app/leads" className="text-blue-600 text-sm mt-2 inline-block">
            Back to leads
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto">
      <div className="mb-6">
        <Link
          href={`/app/leads?id=${leadId}`}
          className="inline-flex items-center gap-1.5 text-sm text-[#888] hover:text-[#333] transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to lead
        </Link>
      </div>

      <div className="bg-white border border-[#e8e8e8] rounded-xl overflow-hidden shadow-sm">
        <div className="bg-gradient-to-r from-[#0f172a] to-[#1e293b] px-5 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-full bg-white/10 flex items-center justify-center">
                <User className="h-5 w-5 text-white" />
              </div>
              <div>
                <h1 className="text-white font-semibold text-lg">{data.leadName}</h1>
                <div className="flex items-center gap-2 text-sm text-white/60">
                  <Phone className="h-3.5 w-3.5" />
                  {data.leadPhone}
                </div>
              </div>
            </div>
            <div className="text-right">
              <div className="text-white font-bold text-xl">{data.score}/100</div>
              <div className="text-white/50 text-xs">Lead Score</div>
            </div>
          </div>
        </div>

        {data.bullets.length > 0 && (
          <div className="px-5 py-3 bg-[#f8fafc] border-b border-[#e8e8e8]">
            <p className="text-xs font-semibold text-[#64748b] uppercase tracking-wider mb-2">Key Signals</p>
            {data.bullets.map((b, i) => (
              <p key={i} className="text-sm text-[#334155] mb-1">
                • {b}
              </p>
            ))}
          </div>
        )}

        <div className="px-5 py-3 border-b border-[#e8e8e8] flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-[#94a3b8]" />
          <span className="text-xs font-medium text-[#64748b]">
            {data.messages.length} messages &middot; {data.source} &middot; {data.status}
          </span>
        </div>

        <div className="px-4 py-4 space-y-3 max-h-[60vh] overflow-y-auto">
          {data.messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex ${msg.direction === "outbound" ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`max-w-[80%] rounded-2xl px-4 py-2.5 ${
                  msg.direction === "outbound"
                    ? "bg-[#0f172a] text-white"
                    : "bg-[#f1f5f9] text-[#0f172a]"
                }`}
              >
                <p className="text-sm whitespace-pre-wrap leading-relaxed">{msg.body}</p>
                <p
                  className={`text-[10px] mt-1 ${
                    msg.direction === "outbound" ? "text-white/40" : "text-[#94a3b8]"
                  }`}
                >
                  {new Date(msg.createdAt).toLocaleString("en-US", {
                    month: "short",
                    day: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                  {msg.isAiGenerated ? " · AI" : ""}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
