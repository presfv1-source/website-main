"use client";

import { useState, useRef, useCallback } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Send,
  RotateCcw,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
  Bot,
  User,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Loader2,
  FlaskConical,
} from "lucide-react";

interface QaMessage {
  role: "lead" | "agent";
  text: string;
}

interface SimulationResult {
  replyText: string;
  extracted: Record<string, string | null | undefined>;
  isQualified: boolean;
  needsHuman: boolean;
  humanReason?: string;
  summary: string;
  qualificationState: string;
  score: {
    total: number;
    confidence: string;
    intentType: string;
    components: Record<string, number>;
    hardGatesPassed: boolean;
    hardGates: Record<string, boolean>;
    reasonCodes: string[];
    missingFields: string[];
  };
  humanReview: {
    trigger: boolean;
    reason: string | null;
  };
  routeResult: string;
  pipelineAction: string;
  knownFields?: Record<string, string | null>;
}

interface Turn {
  leadMessage: string;
  result: SimulationResult;
}

const LEAD_TYPES = [
  { value: "buyer", label: "Buyer" },
  { value: "seller", label: "Seller" },
] as const;

const CONVERSATION_STYLES = [
  { value: "direct", label: "Direct" },
  { value: "conversational", label: "Conversational" },
  { value: "concierge", label: "Concierge" },
] as const;

function ScoreBadge({ score }: { score: number }) {
  let color = "bg-red-100 text-red-700 border-red-200";
  if (score >= 60) color = "bg-green-100 text-green-700 border-green-200";
  else if (score >= 30) color = "bg-yellow-100 text-yellow-700 border-yellow-200";

  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${color}`}>
      {score}/100
    </span>
  );
}

function StateBadge({ state }: { state: string }) {
  const styles: Record<string, string> = {
    qualifying: "bg-blue-100 text-blue-700 border-blue-200",
    qualified: "bg-green-100 text-green-700 border-green-200",
    needs_action: "bg-orange-100 text-orange-700 border-orange-200",
    qualifying_with_pending_question: "bg-amber-100 text-amber-700 border-amber-200",
    human_review: "bg-yellow-100 text-yellow-700 border-yellow-200",
    dead: "bg-gray-100 text-gray-600 border-gray-200",
  };
  const labels: Record<string, string> = {
    qualifying: "Qualifying",
    qualified: "Qualified",
    needs_action: "Needs Action",
    qualifying_with_pending_question: "AI Qualifying + Q Pending",
    human_review: "Human Review",
    dead: "Dead / Opted Out",
  };

  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${styles[state] || styles.qualifying}`}>
      {labels[state] || state}
    </span>
  );
}

function RouteBadge({ route }: { route: string }) {
  const styles: Record<string, string> = {
    continue_ai: "bg-blue-50 text-blue-600 border-blue-200",
    continue_ai_flag_question: "bg-amber-50 text-amber-600 border-amber-200",
    hand_off_to_agent: "bg-green-50 text-green-600 border-green-200",
    human_review: "bg-yellow-50 text-yellow-600 border-yellow-200",
    close_conversation: "bg-gray-50 text-gray-600 border-gray-200",
  };
  const labels: Record<string, string> = {
    continue_ai: "Continue AI",
    continue_ai_flag_question: "AI Continues + Flag Question",
    hand_off_to_agent: "Hand Off to Agent",
    human_review: "Human Review",
    close_conversation: "Close Conversation",
  };

  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${styles[route] || styles.continue_ai}`}>
      {labels[route] || route}
    </span>
  );
}

export default function QaWorkspacePage() {
  const [leadType, setLeadType] = useState<"buyer" | "seller">("buyer");
  const [messageInput, setMessageInput] = useState("");
  const [conversationHistory, setConversationHistory] = useState<QaMessage[]>([]);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [knownFields, setKnownFields] = useState<Record<string, string | null>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [configOpen, setConfigOpen] = useState(false);
  const [expandedTurns, setExpandedTurns] = useState<Set<number>>(new Set());

  const [brokerageName, setBrokerageName] = useState("");
  const [market, setMarket] = useState("");
  const [timezone, setTimezone] = useState("");
  const [specialties, setSpecialties] = useState("");
  const [conversationStyle, setConversationStyle] = useState("conversational");

  const chatEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const scrollToBottom = useCallback(() => {
    setTimeout(() => chatEndRef.current?.scrollIntoView({ behavior: "smooth" }), 100);
  }, []);

  const handleSend = async () => {
    const text = messageInput.trim();
    if (!text || loading) return;

    setMessageInput("");
    setError(null);

    const newMessage: QaMessage = { role: "lead", text };
    const updatedHistory = [...conversationHistory, newMessage];
    setConversationHistory(updatedHistory);
    setLoading(true);
    scrollToBottom();

    try {
      const res = await fetch("/api/owner/qa/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          leadType,
          messages: updatedHistory,
          brokerageConfig: {
            name: brokerageName || undefined,
            market: market || undefined,
            timezone: timezone || undefined,
            specialties: specialties || undefined,
            conversationStyle,
          },
          knownFields,
        }),
      });

      const json = await res.json();

      if (!json.success) {
        setError(json.error || "Simulation failed");
        setLoading(false);
        return;
      }

      const result = json.data as SimulationResult;
      const agentReply: QaMessage = { role: "agent", text: result.replyText };
      const finalHistory = [...updatedHistory, agentReply];
      setConversationHistory(finalHistory);

      if (result.knownFields) {
        setKnownFields(result.knownFields);
      }

      const newTurn: Turn = { leadMessage: text, result };
      setTurns((prev) => [...prev, newTurn]);
      setExpandedTurns((prev) => new Set([...prev, turns.length]));
      scrollToBottom();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
      inputRef.current?.focus();
    }
  };

  const handleReset = () => {
    setConversationHistory([]);
    setTurns([]);
    setKnownFields({});
    setError(null);
    setExpandedTurns(new Set());
    inputRef.current?.focus();
  };

  const handleCopyTranscript = () => {
    const transcript = conversationHistory
      .map((m) => `${m.role === "lead" ? "LEAD" : "AI"}: ${m.text}`)
      .join("\n\n");
    navigator.clipboard.writeText(transcript);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const toggleTurn = (index: number) => {
    setExpandedTurns((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  const latestResult = turns.length > 0 ? turns[turns.length - 1].result : null;

  return (
    <div className="min-h-screen bg-[#f8f9fa]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
        <Link
          href="/app/owner"
          className="mb-3 inline-flex items-center gap-1.5 text-xs font-medium text-gray-500 hover:text-gray-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Admin Console
        </Link>
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-violet-500 to-purple-600 flex items-center justify-center shadow-sm">
              <FlaskConical className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold tracking-normal text-gray-950">QA Lab</h1>
              <p className="text-sm text-gray-500">Test AI lead conversations with the real pipeline</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {conversationHistory.length > 0 && (
              <>
                <button
                  onClick={handleCopyTranscript}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-gray-600 bg-white border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-green-500" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? "Copied" : "Copy transcript"}
                </button>
                <button
                  onClick={handleReset}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-gray-600 bg-white border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset
                </button>
              </>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 space-y-4">
            <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
              <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between">
                <span className="text-sm font-medium text-gray-700">Configuration</span>
                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-2">
                    {LEAD_TYPES.map((lt) => (
                      <button
                        key={lt.value}
                        onClick={() => setLeadType(lt.value)}
                        disabled={conversationHistory.length > 0}
                        className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                          leadType === lt.value
                            ? "bg-blue-100 text-blue-700 border border-blue-200"
                            : "text-gray-500 border border-gray-200 hover:bg-gray-50"
                        } ${conversationHistory.length > 0 ? "opacity-50 cursor-not-allowed" : ""}`}
                      >
                        {lt.label}
                      </button>
                    ))}
                  </div>
                  <button
                    onClick={() => setConfigOpen(!configOpen)}
                    className="text-gray-400 hover:text-gray-600"
                  >
                    {configOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {configOpen && (
                <div className="px-4 py-3 bg-gray-50/50 border-b border-gray-100 space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-gray-500 mb-1">Brokerage Name</label>
                      <input
                        type="text"
                        value={brokerageName}
                        onChange={(e) => setBrokerageName(e.target.value)}
                        placeholder="Test Brokerage"
                        className="w-full px-2.5 py-1.5 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-300 bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-gray-500 mb-1">Market Area</label>
                      <input
                        type="text"
                        value={market}
                        onChange={(e) => setMarket(e.target.value)}
                        placeholder="Houston, TX"
                        className="w-full px-2.5 py-1.5 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-300 bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-gray-500 mb-1">Timezone</label>
                      <input
                        type="text"
                        value={timezone}
                        onChange={(e) => setTimezone(e.target.value)}
                        placeholder="America/Chicago"
                        className="w-full px-2.5 py-1.5 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-300 bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-gray-500 mb-1">Specialties</label>
                      <input
                        type="text"
                        value={specialties}
                        onChange={(e) => setSpecialties(e.target.value)}
                        placeholder="Luxury, First-time"
                        className="w-full px-2.5 py-1.5 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-300 bg-white"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-gray-500 mb-1">Conversation Style</label>
                    <div className="flex items-center gap-2">
                      {CONVERSATION_STYLES.map((cs) => (
                        <button
                          key={cs.value}
                          onClick={() => setConversationStyle(cs.value)}
                          className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                            conversationStyle === cs.value
                              ? "bg-violet-100 text-violet-700 border border-violet-200"
                              : "text-gray-500 border border-gray-200 hover:bg-gray-50"
                          }`}
                        >
                          {cs.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="bg-white rounded-xl border border-gray-200 shadow-sm flex flex-col" style={{ height: "calc(100vh - 320px)", minHeight: "400px" }}>
              <div className="px-4 py-3 border-b border-gray-100">
                <span className="text-sm font-medium text-gray-700">Conversation</span>
                {conversationHistory.length > 0 && (
                  <span className="ml-2 text-xs text-gray-400">
                    {conversationHistory.filter((m) => m.role === "lead").length} lead messages
                  </span>
                )}
              </div>

              <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
                {conversationHistory.length === 0 && !loading && (
                  <div className="flex flex-col items-center justify-center h-full text-gray-400">
                    <Bot className="w-10 h-10 mb-2 opacity-30" />
                    <p className="text-sm">Send a message to start testing</p>
                    <p className="text-xs mt-1">Type as a {leadType} lead would</p>
                  </div>
                )}
                {conversationHistory.map((msg, i) => (
                  <div key={i} className={`flex ${msg.role === "lead" ? "justify-end" : "justify-start"}`}>
                    <div className={`flex items-start gap-2 max-w-[85%] ${msg.role === "lead" ? "flex-row-reverse" : ""}`}>
                      <div className={`w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5 ${
                        msg.role === "lead" ? "bg-blue-100" : "bg-violet-100"
                      }`}>
                        {msg.role === "lead" ? (
                          <User className="w-3.5 h-3.5 text-blue-600" />
                        ) : (
                          <Bot className="w-3.5 h-3.5 text-violet-600" />
                        )}
                      </div>
                      <div className={`px-3 py-2 rounded-xl text-sm ${
                        msg.role === "lead"
                          ? "bg-blue-500 text-white"
                          : "bg-gray-100 text-gray-800"
                      }`}>
                        {msg.text}
                      </div>
                    </div>
                  </div>
                ))}
                {loading && (
                  <div className="flex justify-start">
                    <div className="flex items-start gap-2">
                      <div className="w-6 h-6 rounded-full bg-violet-100 flex items-center justify-center flex-shrink-0 mt-0.5">
                        <Bot className="w-3.5 h-3.5 text-violet-600" />
                      </div>
                      <div className="px-3 py-2 rounded-xl bg-gray-100">
                        <Loader2 className="w-4 h-4 text-gray-400 animate-spin" />
                      </div>
                    </div>
                  </div>
                )}
                <div ref={chatEndRef} />
              </div>

              <div className="px-4 py-3 border-t border-gray-100">
                {error && (
                  <div className="flex items-center gap-2 text-xs text-red-600 bg-red-50 rounded-lg px-3 py-2 mb-2">
                    <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
                    {error}
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <input
                    ref={inputRef}
                    type="text"
                    value={messageInput}
                    onChange={(e) => setMessageInput(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && handleSend()}
                    placeholder={`Type as a ${leadType} lead...`}
                    disabled={loading}
                    className="flex-1 px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-300 focus:border-transparent disabled:opacity-50 bg-white"
                    autoFocus
                  />
                  <button
                    onClick={handleSend}
                    disabled={loading || !messageInput.trim()}
                    className="p-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 space-y-4">
            {latestResult && (
              <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
                <div className="px-4 py-3 border-b border-gray-100">
                  <span className="text-sm font-medium text-gray-700">Current State</span>
                </div>
                <div className="px-4 py-3">
                  <div className="flex flex-wrap items-center gap-3 mb-3">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs text-gray-500">Score:</span>
                      <ScoreBadge score={latestResult.score.total} />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs text-gray-500">State:</span>
                      <StateBadge state={latestResult.qualificationState} />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs text-gray-500">Route:</span>
                      <RouteBadge route={latestResult.routeResult} />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs text-gray-500">Confidence:</span>
                      <span className="text-xs font-medium text-gray-700">{latestResult.score.confidence}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs text-gray-500">Intent:</span>
                      <span className="text-xs font-medium text-gray-700">{latestResult.score.intentType}</span>
                    </div>
                  </div>

                  {latestResult.score.missingFields.length > 0 && (
                    <div className="flex items-center gap-2 text-xs text-amber-700 bg-amber-50 rounded-lg px-3 py-1.5 mb-3">
                      <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
                      Missing: {latestResult.score.missingFields.join(", ")}
                    </div>
                  )}

                  {latestResult.needsHuman && latestResult.humanReason && (
                    <div className="flex items-center gap-2 text-xs text-orange-700 bg-orange-50 rounded-lg px-3 py-1.5 mb-3">
                      <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
                      Handoff: {latestResult.humanReason}
                    </div>
                  )}

                  {latestResult.humanReview.trigger && latestResult.humanReview.reason && (
                    <div className="flex items-center gap-2 text-xs text-yellow-700 bg-yellow-50 rounded-lg px-3 py-1.5 mb-3">
                      <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
                      Review: {latestResult.humanReview.reason}
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden" style={{ maxHeight: latestResult ? "calc(100vh - 500px)" : "calc(100vh - 240px)", minHeight: "300px" }}>
              <div className="px-4 py-3 border-b border-gray-100">
                <span className="text-sm font-medium text-gray-700">Pipeline Output</span>
                <span className="ml-2 text-xs text-gray-400">
                  {turns.length} turn{turns.length !== 1 ? "s" : ""}
                </span>
              </div>

              <div className="overflow-y-auto" style={{ maxHeight: "calc(100% - 48px)" }}>
                {turns.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-16 text-gray-400">
                    <FlaskConical className="w-8 h-8 mb-2 opacity-30" />
                    <p className="text-sm">Pipeline results will appear here</p>
                  </div>
                ) : (
                  <div className="divide-y divide-gray-100">
                    {turns.map((turn, i) => {
                      const isExpanded = expandedTurns.has(i);
                      const r = turn.result;

                      return (
                        <div key={i} className="px-4 py-3">
                          <button
                            onClick={() => toggleTurn(i)}
                            className="w-full flex items-center justify-between text-left"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-xs font-mono text-gray-400 flex-shrink-0">#{i + 1}</span>
                              <span className="text-sm text-gray-700 truncate">&ldquo;{turn.leadMessage}&rdquo;</span>
                              <ScoreBadge score={r.score.total} />
                              <StateBadge state={r.qualificationState} />
                            </div>
                            {isExpanded ? (
                              <ChevronUp className="w-4 h-4 text-gray-400 flex-shrink-0" />
                            ) : (
                              <ChevronDown className="w-4 h-4 text-gray-400 flex-shrink-0" />
                            )}
                          </button>

                          {isExpanded && (
                            <div className="mt-3 space-y-3">
                              <div>
                                <div className="text-[11px] font-medium text-gray-500 uppercase tracking-wider mb-1">AI Reply</div>
                                <div className="text-sm text-gray-800 bg-gray-50 rounded-lg px-3 py-2">
                                  {r.replyText}
                                </div>
                              </div>

                              <div>
                                <div className="text-[11px] font-medium text-gray-500 uppercase tracking-wider mb-1">Extracted Fields</div>
                                <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                                  {Object.entries(r.extracted)
                                    .filter(([, v]) => v != null && v !== "" && v !== "null" && v !== "unknown")
                                    .map(([key, val]) => (
                                      <div key={key} className="flex items-baseline gap-1.5">
                                        <span className="text-gray-500 font-mono">{key}:</span>
                                        <span className="text-gray-800 font-medium">{String(val)}</span>
                                      </div>
                                    ))}
                                  {Object.entries(r.extracted).filter(([, v]) => v != null && v !== "" && v !== "null" && v !== "unknown").length === 0 && (
                                    <span className="text-gray-400 col-span-2">No fields extracted yet</span>
                                  )}
                                </div>
                              </div>

                              <div>
                                <div className="text-[11px] font-medium text-gray-500 uppercase tracking-wider mb-1">Score Breakdown</div>
                                <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                                  {Object.entries(r.score.components).map(([key, val]) => (
                                    <div key={key} className="flex items-baseline gap-1.5">
                                      <span className="text-gray-500 font-mono">{key}:</span>
                                      <span className={`font-medium ${val > 0 ? "text-green-600" : val < 0 ? "text-red-600" : "text-gray-400"}`}>
                                        {val > 0 ? "+" : ""}{val}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </div>

                              <div>
                                <div className="text-[11px] font-medium text-gray-500 uppercase tracking-wider mb-1">Hard Gates</div>
                                <div className="flex flex-wrap gap-2">
                                  {Object.entries(r.score.hardGates).map(([key, passed]) => (
                                    <span
                                      key={key}
                                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium ${
                                        passed ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"
                                      }`}
                                    >
                                      {passed ? <CheckCircle2 className="w-3 h-3" /> : <XCircle className="w-3 h-3" />}
                                      {key}
                                    </span>
                                  ))}
                                </div>
                              </div>

                              {r.score.reasonCodes.length > 0 && (
                                <div>
                                  <div className="text-[11px] font-medium text-gray-500 uppercase tracking-wider mb-1">Reason Codes</div>
                                  <div className="flex flex-wrap gap-1.5">
                                    {r.score.reasonCodes.map((code, ci) => (
                                      <span key={ci} className="px-2 py-0.5 bg-blue-50 text-blue-700 rounded text-[11px] font-medium">
                                        {code}
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              )}

                              <div className="space-y-1.5 pt-1">
                                <div className="flex items-center gap-3">
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-[11px] text-gray-500">Route:</span>
                                    <RouteBadge route={r.routeResult} />
                                  </div>
                                  {r.summary && (
                                    <div className="text-xs text-gray-500 italic truncate">
                                      {r.summary}
                                    </div>
                                  )}
                                </div>
                                {r.pipelineAction && (
                                  <div className="text-[11px] text-gray-500 bg-gray-50 rounded px-2 py-1 font-mono">
                                    {r.pipelineAction}
                                  </div>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
