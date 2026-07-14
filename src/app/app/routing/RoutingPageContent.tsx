"use client";

import { useState, useEffect, useMemo, useCallback } from "react";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useUser } from "@/hooks/useUser";
import { Button } from "@/components/ui/button";
import {
  Check,
  ChevronDown,
  Filter,
  GripVertical,
  Inbox,
  Info,
  MessageCircle,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { motion } from "framer-motion";
import type { Agent } from "@/lib/types";
import { cn } from "@/lib/utils";

type Mode = "round-robin" | "broker-only" | "rules-based";

const DEFAULT_COMMITMENT_FLOW_BY_MODE: Record<Mode, boolean> = {
  "round-robin": true,
  "rules-based": true,
  "broker-only": false,
};

interface RoutingHealth {
  active_agents: number;
  total_agents: number;
  unassigned_qualified: number;
  last_routed: string | null;
  next_agent_id?: string | null;
  next_agent_name?: string | null;
}

interface AgentQueueItem extends Agent {
  role?: string;
  routing?: {
    receivesLeads: boolean;
    nextInLine: boolean;
    lastAssignedAt: string | null;
    totalAssigned: number;
  };
}

interface RuleCondition {
  field: string;
  operator: string;
  value: string;
}

interface RoutingRule {
  id: string;
  name: string;
  conditions: RuleCondition[];
  targetAgentId: string | null;
  priority: number;
  isActive: boolean;
}

const CONDITION_FIELDS = [
  { value: "source", label: "Lead Source" },
  { value: "lead_type", label: "Lead Type (Buyer/Seller)" },
  { value: "budget_min", label: "Budget Min ($)" },
  { value: "budget_max", label: "Budget Max ($)" },
  { value: "area", label: "Area / Neighborhood" },
  { value: "zip", label: "Zip Code" },
  { value: "property_type", label: "Property Type" },
  { value: "language", label: "Language" },
  { value: "tags", label: "Tags" },
];

const OPERATORS_BY_FIELD: Record<string, { value: string; label: string }[]> = {
  source: [
    { value: "equals", label: "is" },
    { value: "contains", label: "contains" },
  ],
  lead_type: [
    { value: "equals", label: "is" },
    { value: "contains", label: "contains" },
  ],
  budget_min: [{ value: "gte", label: "at least" }],
  budget_max: [{ value: "lte", label: "at most" }],
  area: [
    { value: "equals", label: "is" },
    { value: "contains", label: "contains" },
  ],
  zip: [
    { value: "equals", label: "is" },
    { value: "contains", label: "contains" },
  ],
  property_type: [
    { value: "equals", label: "is" },
    { value: "contains", label: "contains" },
  ],
  language: [
    { value: "equals", label: "is" },
    { value: "contains", label: "contains" },
  ],
  tags: [
    { value: "contains", label: "includes" },
    { value: "in", label: "any of" },
  ],
};

function formatTimeAgo(iso: string | null): string {
  if (!iso) return "\u2014";
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

interface RoutingPageContentProps {
  agents: Agent[];
  demoEnabled: boolean;
  dbFetchError: boolean;
  hasBrokerage?: boolean;
  /** Rendered inside the combined Team page: drop full-page chrome (own
   *  header band, full-bleed background) and render as a stacked section. */
  embedded?: boolean;
}

const SETUP_OPTIONS: { mode: Mode; label: string; description: string; icon: typeof RefreshCw }[] = [
  {
    mode: "round-robin",
    label: "Round robin",
    description: "Distribute new leads evenly across your active agents in rotation.",
    icon: RefreshCw,
  },
  {
    mode: "broker-only",
    label: "Broker review first",
    description: "Send every lead to the broker queue for review before assigning to an agent.",
    icon: Inbox,
  },
  {
    mode: "rules-based",
    label: "Manual assignment",
    description: "Define rules so each lead lands with the right agent based on source, area, or budget.",
    icon: Filter,
  },
];

function RoutingEmptyState({
  onSetUp,
  canUseAdvancedRouting,
  embedded = false,
}: {
  onSetUp: (mode: Mode) => void;
  canUseAdvancedRouting: boolean;
  embedded?: boolean;
}) {
  return (
    <div className={embedded ? "space-y-8" : "-m-4 sm:-m-6 lg:-m-8 min-h-screen bg-[#fafafa]"}>
      {embedded ? (
        <div>
          <h2 className="text-base font-semibold text-foreground">How new leads are assigned</h2>
          <p className="text-[13px] text-muted-foreground mt-0.5">Decide how new leads are assigned to your team.</p>
        </div>
      ) : (
        <div className="border-b border-[#e8e8e8] bg-white">
          <div className="max-w-4xl mx-auto px-6 sm:px-8 lg:px-10 py-8 sm:py-10">
            <h1 className="text-[22px] font-display font-semibold tracking-tight text-[#111111]">Routing</h1>
            <p className="text-[13px] text-[#999] font-sans mt-1">Decide how new leads are assigned to your team.</p>
          </div>
        </div>
      )}
      <div className={embedded ? "space-y-8" : "max-w-4xl mx-auto px-6 sm:px-8 lg:px-10 py-8 sm:py-10 space-y-8"}>
        <div className="rounded-xl border border-[#e8e8e8] bg-white p-6">
          <p className="text-sm font-medium text-[#666]">No routing rules yet.</p>
          <p className="text-sm text-[#888] mt-1">
            Pick how new leads should be assigned and we&apos;ll set up the rest.
          </p>
          <div className="mt-4">
            <Button
              type="button"
              onClick={() => onSetUp("round-robin")}
              className="bg-[#111] hover:bg-[#222] text-white rounded-xl px-5"
            >
              Set up routing
            </Button>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          {SETUP_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const isLocked = opt.mode === "rules-based" && !canUseAdvancedRouting;
            return (
              <button
                key={opt.mode}
                type="button"
                onClick={() => !isLocked && onSetUp(opt.mode)}
                disabled={isLocked}
                className={cn(
                  "relative rounded-xl text-left transition-all duration-200 p-5 border-2 border-[#e8e8e8] bg-white hover:border-[#111] hover:shadow-sm",
                  isLocked && "opacity-50 cursor-not-allowed hover:border-[#e8e8e8] hover:shadow-none",
                )}
              >
                <div className="flex items-center justify-between mb-3">
                  <div className="h-10 w-10 rounded-xl flex items-center justify-center bg-[#f5f5f5] text-[#888]">
                    <Icon className="h-5 w-5" />
                  </div>
                  {isLocked && (
                    <span className="rounded-full bg-[#f0f0f0] px-2.5 py-0.5 text-[10px] font-bold text-[#888] uppercase tracking-wide">
                      Pro
                    </span>
                  )}
                </div>
                <p className="font-semibold text-[15px] text-[#111]">{opt.label}</p>
                <p className="text-sm text-[#888] mt-1 leading-relaxed">{opt.description}</p>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

const initialOrderFromAgents = (agents: Agent[]): string[] => {
  return [...agents]
    .sort((a, b) => (b.roundRobinWeight ?? 5) - (a.roundRobinWeight ?? 5))
    .map((a) => a.id);
};

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function normalizeCondition(c: unknown): RuleCondition | null {
  if (!isRecord(c)) return null;
  if (typeof c.field !== "string" || typeof c.operator !== "string" || typeof c.value !== "string") return null;
  return { field: c.field, operator: c.operator, value: c.value };
}

function normalizeRules(raw: unknown): RoutingRule[] {
  if (!Array.isArray(raw)) return [];
  const result: RoutingRule[] = [];
  for (const r of raw) {
    if (!isRecord(r) || typeof r.id !== "string" || !r.id) continue;
    result.push({
      id: r.id,
      name: typeof r.name === "string" ? r.name : "",
      priority: typeof r.priority === "number" ? r.priority : 0,
      isActive: typeof r.isActive === "boolean" ? r.isActive : true,
      targetAgentId: typeof r.targetAgentId === "string" ? r.targetAgentId : null,
      conditions: Array.isArray(r.conditions)
        ? (r.conditions.map(normalizeCondition).filter(Boolean) as RuleCondition[])
        : [],
    });
  }
  return result;
}

function normalizeAgentQueue(raw: unknown, fallbackAgents: Agent[]): AgentQueueItem[] {
  if (!Array.isArray(raw)) return fallbackAgents as AgentQueueItem[];

  const result: AgentQueueItem[] = [];
  for (const item of raw) {
    if (!isRecord(item) || typeof item.id !== "string" || !item.id) continue;

    const metrics = isRecord(item.metrics) ? item.metrics : {};
    const routing = isRecord(item.routing) ? item.routing : {};

    result.push({
      id: item.id,
      name: typeof item.name === "string" && item.name ? item.name : "Unknown",
      email: typeof item.email === "string" ? item.email : "",
      phone: typeof item.phone === "string" ? item.phone : "",
      active: typeof item.active === "boolean" ? item.active : false,
      role: typeof item.role === "string" ? item.role : "agent",
      roundRobinWeight: typeof item.roundRobinWeight === "number" ? item.roundRobinWeight : 5,
      metrics: {
        leadsAssigned: typeof metrics.leadsAssigned === "number" ? metrics.leadsAssigned : 0,
        qualifiedCount: typeof metrics.qualifiedCount === "number" ? metrics.qualifiedCount : 0,
        appointmentsSet: typeof metrics.appointmentsSet === "number" ? metrics.appointmentsSet : 0,
        closedCount: typeof metrics.closedCount === "number" ? metrics.closedCount : 0,
      },
      routing: {
        receivesLeads: typeof routing.receivesLeads === "boolean" ? routing.receivesLeads : false,
        nextInLine: typeof routing.nextInLine === "boolean" ? routing.nextInLine : false,
        lastAssignedAt: typeof routing.lastAssignedAt === "string" ? routing.lastAssignedAt : null,
        totalAssigned: typeof routing.totalAssigned === "number" ? routing.totalAssigned : 0,
      },
    });
  }

  return result.length > 0 ? result : fallbackAgents as AgentQueueItem[];
}

const modeConfig: Record<Mode, { icon: typeof RefreshCw; label: string; description: string }> = {
  "round-robin": {
    icon: RefreshCw,
    label: "Round Robin",
    description: "Distribute leads equally across all active agents in rotation.",
  },
  "broker-only": {
    icon: Inbox,
    label: "Broker-Only",
    description: "All leads go to your queue. You review and assign manually.",
  },
  "rules-based": {
    icon: Filter,
    label: "Rules-Based",
    description: "Auto-route leads based on source, area, budget, type, and more.",
  },
};

function CommitmentFlowToggle({
  mode,
  enabled,
  globallyDisabled,
  onChange,
}: {
  mode: Mode;
  enabled: boolean;
  globallyDisabled: boolean;
  onChange: (next: boolean) => void;
}) {
  const modeLabel = modeConfig[mode]?.label ?? mode;
  const isDisabled = globallyDisabled;
  const effectiveEnabled = enabled && !globallyDisabled;
  return (
    <div className="rounded-xl border border-[#e8e8e8] bg-white p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <div className="h-9 w-9 rounded-xl bg-[#f5f5f5] text-[#666] flex items-center justify-center shrink-0">
            <MessageCircle className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h3 className="font-semibold text-[15px] text-[#111]">
              AI follow-up scheduling in {modeLabel}
            </h3>
            <p className="text-sm text-[#666] mt-1 leading-relaxed">
              When on, the AI follows up after a lead qualifies and locks in a follow-up
              window before handing off. Turn off to send leads straight to an agent
              without the AI securing a follow-up time first.
            </p>
            {globallyDisabled && (
              <p className="text-xs text-amber-700 mt-2">
                AI follow-up scheduling is turned off for your brokerage. Re-enable it in
                onboarding settings to use per-mode controls.
              </p>
            )}
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={effectiveEnabled}
          aria-disabled={isDisabled}
          onClick={() => !isDisabled && onChange(!enabled)}
          className={cn(
            "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors",
            isDisabled
              ? "bg-[#eee] cursor-not-allowed"
              : effectiveEnabled
                ? "bg-[#111]"
                : "bg-[#ddd] hover:bg-[#ccc]"
          )}
        >
          <span
            className={cn(
              "inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform",
              effectiveEnabled ? "translate-x-5" : "translate-x-0.5"
            )}
          />
        </button>
      </div>
      <div className="mt-3 text-xs text-[#888]">
        Status:{" "}
        <span
          className={cn(
            "font-semibold",
            effectiveEnabled ? "text-emerald-600" : "text-[#666]"
          )}
        >
          {effectiveEnabled ? "Enabled for new leads" : "Skipped for new leads"}
        </span>
      </div>
    </div>
  );
}

function SortableAgentRow({
  agent,
  index,
}: {
  agent: AgentQueueItem;
  index: number;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: agent.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  const initials = (agent.name ?? "A")
    .split(" ")
    .map((w) => w[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);
  const receivesLeads = agent.routing?.receivesLeads ?? agent.active;
  const nextInLine = agent.routing?.nextInLine ?? false;
  const leadsAssigned = agent.metrics?.leadsAssigned ?? 0;
  const lastAssigned = formatTimeAgo(agent.routing?.lastAssignedAt ?? null);

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        "flex items-center gap-4 p-4 sm:p-5 rounded-xl border transition-all duration-200",
        isDragging
          ? "opacity-60 bg-[#f8f8f8] border-[#ccc] shadow-lg scale-[1.01] z-50"
          : nextInLine
            ? "bg-white border-emerald-300 shadow-sm ring-1 ring-emerald-100"
            : "bg-white border-[#e8e8e8] hover:border-[#d0d0d0] hover:shadow-sm"
      )}
    >
      <div
        className="flex-shrink-0 cursor-grab active:cursor-grabbing p-2 -m-1 rounded-lg hover:bg-[#f0f0f0] active:bg-[#e8e8e8] transition-all touch-manipulation"
        {...attributes}
        {...listeners}
      >
        <GripVertical className="h-5 w-5 text-[#ccc] hover:text-[#888] transition-colors" />
      </div>

      <div className="flex items-center gap-3 flex-1 min-w-0">
        <div className="h-10 w-10 rounded-full flex items-center justify-center bg-slate-100 text-slate-600 text-xs font-bold flex-shrink-0">
          {initials}
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold text-[15px] text-[#111] truncate">{agent.name}</p>
            {nextInLine && (
              <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-700">
                Next lead
              </span>
            )}
          </div>
          <div className="flex items-center gap-3 mt-0.5">
            <span className="text-xs text-[#999] flex items-center gap-1.5">
              <span className={cn(
                "inline-block h-2 w-2 rounded-full flex-shrink-0",
                receivesLeads ? "bg-emerald-500" : agent.active ? "bg-amber-400" : "bg-[#ccc]"
              )} />
              {receivesLeads ? "Receiving leads" : agent.active ? "Active, not in round robin" : "Inactive"}
            </span>
            <span className="text-xs text-[#bbb]">
              {leadsAssigned} active assigned
            </span>
            <span className="hidden sm:inline text-xs text-[#bbb]">
              {lastAssigned === "\u2014" ? "No routed leads yet" : `Last assigned ${lastAssigned}`}
            </span>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <div className="hidden sm:block text-xs text-[#999] font-semibold bg-[#f5f5f5] rounded-lg px-2.5 py-1.5 tabular-nums">
          Weight {agent.roundRobinWeight ?? 5}
        </div>
        <div className="text-xs text-[#999] font-semibold bg-[#f5f5f5] rounded-lg px-2.5 py-1.5 tabular-nums">
          #{index + 1}
        </div>
      </div>
    </div>
  );
}

function ConditionRow({
  condition,
  onChange,
  onRemove,
}: {
  condition: RuleCondition;
  onChange: (c: RuleCondition) => void;
  onRemove: () => void;
}) {
  const operators = OPERATORS_BY_FIELD[condition.field] ?? [{ value: "equals", label: "is" }];

  return (
    <div className="flex items-center gap-2 flex-wrap">
      <select
        value={condition.field}
        onChange={(e) => {
          const newField = e.target.value;
          const newOps = OPERATORS_BY_FIELD[newField] ?? [{ value: "equals", label: "is" }];
          onChange({ field: newField, operator: newOps[0].value, value: condition.value });
        }}
        className="h-9 rounded-lg border border-[#ddd] bg-white px-3 text-sm text-[#111] focus:outline-none focus:ring-2 focus:ring-[#111]/10"
      >
        {CONDITION_FIELDS.map((f) => (
          <option key={f.value} value={f.value}>{f.label}</option>
        ))}
      </select>

      <select
        value={condition.operator}
        onChange={(e) => onChange({ ...condition, operator: e.target.value })}
        className="h-9 rounded-lg border border-[#ddd] bg-white px-3 text-sm text-[#111] focus:outline-none focus:ring-2 focus:ring-[#111]/10"
      >
        {operators.map((op) => (
          <option key={op.value} value={op.value}>{op.label}</option>
        ))}
      </select>

      <input
        type={condition.field === "budget_min" || condition.field === "budget_max" ? "number" : "text"}
        value={condition.value}
        onChange={(e) => onChange({ ...condition, value: e.target.value })}
        placeholder={
          condition.field === "source" ? "e.g. Zillow" :
          condition.field === "lead_type" ? "e.g. buyer" :
          condition.field === "budget_min" || condition.field === "budget_max" ? "e.g. 500000" :
          condition.field === "zip" ? "e.g. 78701" :
          condition.field === "area" ? "e.g. Downtown" :
          condition.field === "language" ? "e.g. Spanish" :
          condition.field === "tags" ? "e.g. VIP" :
          "value"
        }
        className="h-9 min-w-[140px] flex-1 rounded-lg border border-[#ddd] bg-white px-3 text-sm text-[#111] placeholder:text-[#bbb] focus:outline-none focus:ring-2 focus:ring-[#111]/10"
      />

      <button
        type="button"
        onClick={onRemove}
        className="h-9 w-9 rounded-lg border border-[#e8e8e8] flex items-center justify-center text-[#999] hover:text-red-500 hover:border-red-200 transition-colors"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

function RuleEditor({
  rule,
  agents,
  onSave,
  onCancel,
  saving,
}: {
  rule: Partial<RoutingRule> & { conditions: RuleCondition[] };
  agents: Agent[];
  onSave: (rule: { name: string; conditions: RuleCondition[]; targetAgentId: string }) => void;
  onCancel: () => void;
  saving: boolean;
}) {
  const [name, setName] = useState(rule.name ?? "");
  const [conditions, setConditions] = useState<RuleCondition[]>(
    (rule.conditions ?? []).length > 0 ? (rule.conditions ?? []) : [{ field: "source", operator: "equals", value: "" }]
  );
  const [targetAgentId, setTargetAgentId] = useState(rule.targetAgentId ?? "");

  function addCondition() {
    setConditions((prev) => [...prev, { field: "source", operator: "equals", value: "" }]);
  }

  function updateCondition(index: number, c: RuleCondition) {
    setConditions((prev) => prev.map((old, i) => (i === index ? c : old)));
  }

  function removeCondition(index: number) {
    setConditions((prev) => prev.filter((_, i) => i !== index));
  }

  function handleSubmit() {
    if (!name.trim()) {
      toast.error("Rule name is required");
      return;
    }
    const validConditions = conditions.filter((c) => c.value.trim());
    if (validConditions.length === 0) {
      toast.error("At least one condition with a value is required");
      return;
    }
    if (!targetAgentId) {
      toast.error("Select a target agent");
      return;
    }
    onSave({ name: name.trim(), conditions: validConditions, targetAgentId });
  }

  return (
    <div className="rounded-xl border-2 border-[#111] bg-white p-6 space-y-5">
      <div>
        <label className="block text-sm font-semibold text-[#111] mb-1.5">Rule Name</label>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Zillow leads → Sarah"
          className="h-10 w-full rounded-lg border border-[#ddd] bg-white px-3 text-sm text-[#111] placeholder:text-[#bbb] focus:outline-none focus:ring-2 focus:ring-[#111]/10"
        />
      </div>

      <div>
        <label className="block text-sm font-semibold text-[#111] mb-2">Conditions</label>
        <p className="text-xs text-[#888] mb-3">All conditions must match for this rule to apply.</p>
        <div className="space-y-2">
          {conditions.map((c, i) => (
            <ConditionRow
              key={i}
              condition={c}
              onChange={(updated) => updateCondition(i, updated)}
              onRemove={() => removeCondition(i)}
            />
          ))}
        </div>
        <button
          type="button"
          onClick={addCondition}
          className="mt-2 text-sm text-[#666] hover:text-[#111] flex items-center gap-1.5 transition-colors"
        >
          <Plus className="h-3.5 w-3.5" /> Add condition
        </button>
      </div>

      <div>
        <label className="block text-sm font-semibold text-[#111] mb-1.5">Assign To</label>
        <select
          value={targetAgentId}
          onChange={(e) => setTargetAgentId(e.target.value)}
          className="h-10 w-full rounded-lg border border-[#ddd] bg-white px-3 text-sm text-[#111] focus:outline-none focus:ring-2 focus:ring-[#111]/10"
        >
          <option value="">Select an agent...</option>
          {agents.map((a) => (
            <option key={a.id} value={a.id}>{a.name}</option>
          ))}
        </select>
      </div>

      <div className="flex items-center gap-3 pt-2">
        <Button
          onClick={handleSubmit}
          disabled={saving}
          className="bg-[#111] hover:bg-[#222] text-white rounded-xl px-5"
        >
          {saving ? "Saving..." : "Save Rule"}
        </Button>
        <button
          type="button"
          onClick={onCancel}
          className="text-sm text-[#888] hover:text-[#111] transition-colors"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

function SortableRuleRow({
  rule,
  agents,
  onEdit,
  onDelete,
  onToggle,
}: {
  rule: RoutingRule;
  agents: Agent[];
  onEdit: () => void;
  onDelete: () => void;
  onToggle: () => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: rule.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  const targetAgent = agents.find((a) => a.id === rule.targetAgentId);

  const conditionSummary = (rule.conditions ?? [])
    .map((c) => {
      const fieldLabel = CONDITION_FIELDS.find((f) => f.value === c.field)?.label ?? c.field;
      const opLabel = (OPERATORS_BY_FIELD[c.field] ?? []).find((o) => o.value === c.operator)?.label ?? c.operator;
      return `${fieldLabel} ${opLabel} "${c.value}"`;
    })
    .join(" AND ");

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        "flex items-center gap-3 p-4 rounded-xl border transition-all duration-200",
        isDragging
          ? "opacity-60 bg-[#f8f8f8] border-[#ccc] shadow-lg z-50"
          : "bg-white border-[#e8e8e8] hover:border-[#d0d0d0] hover:shadow-sm",
        !rule.isActive && "opacity-50"
      )}
    >
      <div
        className="flex-shrink-0 cursor-grab active:cursor-grabbing p-1 rounded-lg hover:bg-[#f0f0f0] transition-all touch-manipulation"
        {...attributes}
        {...listeners}
      >
        <GripVertical className="h-4 w-4 text-[#ccc]" />
      </div>

      <div className="flex-1 min-w-0">
        <p className="font-semibold text-sm text-[#111] truncate">{rule.name}</p>
        <p className="text-xs text-[#888] mt-0.5 truncate">{conditionSummary}</p>
        {targetAgent && (
          <p className="text-xs text-[#666] mt-0.5">
            → {targetAgent.name}
          </p>
        )}
      </div>

      <div className="flex items-center gap-1.5 flex-shrink-0">
        <button
          type="button"
          onClick={onToggle}
          className={cn(
            "h-8 px-2.5 rounded-lg border text-xs font-medium transition-all",
            rule.isActive
              ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
              : "border-[#e8e8e8] bg-[#f5f5f5] text-[#999] hover:bg-[#eee]"
          )}
        >
          {rule.isActive ? "Active" : "Off"}
        </button>
        <button
          type="button"
          onClick={onEdit}
          className="h-8 px-2.5 rounded-lg border border-[#e8e8e8] text-xs font-medium text-[#666] hover:bg-[#f5f5f5] transition-all"
        >
          Edit
        </button>
        <button
          type="button"
          onClick={onDelete}
          className="h-8 w-8 rounded-lg border border-[#e8e8e8] flex items-center justify-center text-[#999] hover:text-red-500 hover:border-red-200 transition-colors"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

export function RoutingPageContent({
  agents,
  demoEnabled,
  dbFetchError,
  hasBrokerage = true,
  embedded = false,
}: RoutingPageContentProps) {
  const { entitlements, isPro } = useUser();
  const [setupStarted, setSetupStarted] = useState(false);
  const isEssentials = !isPro;
  const [mode, setMode] = useState<Mode>("round-robin");
  const [savedMode, setSavedMode] = useState<Mode>("round-robin");
  const [fallbackMode, setFallbackMode] = useState<"round-robin" | "broker-only">("round-robin");
  const [savedFallbackMode, setSavedFallbackMode] = useState<"round-robin" | "broker-only">("round-robin");
  const [commitmentFlowByMode, setCommitmentFlowByMode] = useState<Record<Mode, boolean>>(DEFAULT_COMMITMENT_FLOW_BY_MODE);
  const [savedCommitmentFlowByMode, setSavedCommitmentFlowByMode] = useState<Record<Mode, boolean>>(DEFAULT_COMMITMENT_FLOW_BY_MODE);
  const [commitmentSystemEnabled, setCommitmentSystemEnabled] = useState(true);
  const [queueAgents, setQueueAgents] = useState<AgentQueueItem[]>(() => agents as AgentQueueItem[]);
  const [orderedIds, setOrderedIds] = useState<string[]>(() => initialOrderFromAgents(agents));
  const [orderDirty, setOrderDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [health, setHealth] = useState<RoutingHealth | null>(null);

  const [rules, setRules] = useState<RoutingRule[]>([]);
  const [editingRule, setEditingRule] = useState<(Partial<RoutingRule> & { conditions: RuleCondition[] }) | null>(null);
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [ruleSaving, setRuleSaving] = useState(false);

  const agentsById = useMemo(() => {
    const m: Record<string, AgentQueueItem> = {};
    queueAgents.forEach((a) => { m[a.id] = a; });
    return m;
  }, [queueAgents]);

  const orderedAgents = useMemo(
    () => orderedIds.map((id) => agentsById[id]).filter(Boolean),
    [orderedIds, agentsById]
  );

  useEffect(() => {
    setQueueAgents((prev) => {
      const previousById = new Map(prev.map((agent) => [agent.id, agent]));
      return agents.map((agent) => previousById.get(agent.id) ?? agent as AgentQueueItem);
    });
    setOrderedIds((prev) => {
      const current = new Set(prev);
      const added = agents.filter((a) => !current.has(a.id)).map((a) => a.id);
      if (added.length === 0) return prev;
      return [...prev, ...added];
    });
  }, [agents]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const i = orderedIds.indexOf(active.id as string);
    const j = orderedIds.indexOf(over.id as string);
    if (i === -1 || j === -1) return;
    setOrderedIds((prev) => arrayMove(prev, i, j));
    setOrderDirty(true);
  }

  const ruleIds = useMemo(() => rules.map((r) => r.id), [rules]);

  function handleRuleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setRules((prev) => {
      const oldIndex = prev.findIndex((r) => r.id === active.id);
      const newIndex = prev.findIndex((r) => r.id === over.id);
      if (oldIndex === -1 || newIndex === -1) return prev;
      const newRules = arrayMove(prev, oldIndex, newIndex);
      newRules.forEach((r, i) => {
        if (r.priority !== i) {
          fetch("/api/routing/rules", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: r.id, priority: i }),
          }).catch(() => {});
        }
      });
      return newRules.map((r, i) => ({ ...r, priority: i }));
    });
  }

  useEffect(() => {
    if (demoEnabled) {
      setQueueAgents(agents as AgentQueueItem[]);
      setHealth({
        active_agents: agents.filter(a => a.active).length,
        total_agents: agents.length,
        unassigned_qualified: 0,
        last_routed: null,
      });
      return;
    }
    fetch("/api/routing")
      .then((r) => r.json())
      .then((data) => {
        if (data.success && data.data?.mode) {
          const raw = String(data.data.mode);
          const m: Mode = (raw in modeConfig ? raw : "round-robin") as Mode;
          setMode(m);
          setSavedMode(m);
        }
        if (data.success && data.data?.fallbackMode) {
          const fm = data.data.fallbackMode as "round-robin" | "broker-only";
          setFallbackMode(fm);
          setSavedFallbackMode(fm);
        }
        if (data.success && data.data?.commitmentFlowByMode) {
          const cfm = { ...DEFAULT_COMMITMENT_FLOW_BY_MODE, ...(data.data.commitmentFlowByMode as Partial<Record<Mode, boolean>>) };
          setCommitmentFlowByMode(cfm);
          setSavedCommitmentFlowByMode(cfm);
        }
        if (data.success && typeof data.data?.commitmentSystemEnabled === "boolean") {
          setCommitmentSystemEnabled(data.data.commitmentSystemEnabled);
        }
        if (data.success && data.data?.health) {
          setHealth(data.data.health);
        }
        if (data.success && data.data?.agentQueue) {
          const nextQueue = normalizeAgentQueue(data.data.agentQueue, agents);
          const nextIds = nextQueue.map((agent) => agent.id);
          setQueueAgents(nextQueue);
          setOrderedIds((prev) => {
            if (orderDirty) {
              return [
                ...prev.filter((id) => nextIds.includes(id)),
                ...nextIds.filter((id) => !prev.includes(id)),
              ];
            }
            return nextIds.length > 0 ? nextIds : prev;
          });
        }
        if (data.success && data.data?.rules) {
          setRules(normalizeRules(data.data.rules));
        }
      })
      .catch(() => {});
  }, [demoEnabled, agents]);

  async function handleSave() {
    setSaving(true);
    try {
      if (demoEnabled) {
        toast.success("Demo mode: routing order saved.");
        setOrderDirty(false);
        setSaving(false);
        return;
      }
      const weightsFromOrder: Record<string, number> = {};
      orderedIds.forEach((id, idx) => {
        weightsFromOrder[id] = Math.max(1, 10 - idx);
      });
      const res = await fetch("/api/routing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ weights: weightsFromOrder, mode, fallbackMode, commitmentFlowByMode }),
      });
      const data = await res.json();
      if (data.success) {
        toast.success("Routing saved");
        setOrderDirty(false);
        setSavedMode(mode);
        setSavedFallbackMode(fallbackMode);
        setSavedCommitmentFlowByMode(commitmentFlowByMode);
        setQueueAgents((prev) =>
          prev.map((agent) => ({
            ...agent,
            roundRobinWeight: weightsFromOrder[agent.id] ?? agent.roundRobinWeight,
          }))
        );
      } else {
        toast.error(data.error?.message ?? "Could not save");
      }
    } catch {
      toast.error("Could not save routing settings");
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveRule(ruleData: { name: string; conditions: RuleCondition[]; targetAgentId: string }) {
    setRuleSaving(true);
    try {
      if (editingRuleId) {
        const res = await fetch("/api/routing/rules", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: editingRuleId, ...ruleData }),
        });
        const data = await res.json();
        if (data.success) {
          setRules((prev) => prev.map((r) => (r.id === editingRuleId ? { ...r, ...ruleData, ...data.data } : r)));
          toast.success("Rule updated");
        } else {
          toast.error(data.error?.message ?? "Failed to update rule");
          setRuleSaving(false);
          return;
        }
      } else {
        const res = await fetch("/api/routing/rules", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...ruleData, priority: rules.length }),
        });
        const data = await res.json();
        if (data.success) {
          setRules((prev) => [...prev, data.data]);
          toast.success("Rule created");
        } else {
          toast.error(data.error?.message ?? "Failed to create rule");
          setRuleSaving(false);
          return;
        }
      }
      setEditingRule(null);
      setEditingRuleId(null);
    } catch {
      toast.error("Failed to save rule");
    } finally {
      setRuleSaving(false);
    }
  }

  async function handleDeleteRule(ruleId: string) {
    try {
      const res = await fetch("/api/routing/rules", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: ruleId }),
      });
      const data = await res.json();
      if (data.success) {
        setRules((prev) => prev.filter((r) => r.id !== ruleId));
        toast.success("Rule deleted");
      } else {
        toast.error(data.error?.message ?? "Failed to delete rule");
      }
    } catch {
      toast.error("Failed to delete rule");
    }
  }

  async function handleToggleRule(ruleId: string) {
    const rule = rules.find((r) => r.id === ruleId);
    if (!rule) return;
    try {
      const res = await fetch("/api/routing/rules", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: ruleId, isActive: !rule.isActive }),
      });
      const data = await res.json();
      if (data.success) {
        setRules((prev) => prev.map((r) => (r.id === ruleId ? { ...r, isActive: !r.isActive } : r)));
      }
    } catch {
      toast.error("Failed to toggle rule");
    }
  }

  const commitmentFlowDirty = (Object.keys(commitmentFlowByMode) as Mode[]).some(
    (m) => commitmentFlowByMode[m] !== savedCommitmentFlowByMode[m],
  );
  const isDirty = orderDirty || mode !== savedMode || fallbackMode !== savedFallbackMode || commitmentFlowDirty;
  const activeCount = queueAgents.filter((a) => a.routing?.receivesLeads ?? a.active).length;

  const showEmptySetup =
    !demoEnabled && !setupStarted && rules.length === 0;

  if (showEmptySetup) {
    return (
      <RoutingEmptyState
        canUseAdvancedRouting={!!entitlements.canUseAdvancedRouting}
        embedded={embedded}
        onSetUp={(chosenMode) => {
          setMode(chosenMode);
          setSetupStarted(true);
        }}
      />
    );
  }

  const healthLine = health && (
    <div className="flex items-center gap-6 mt-5 text-sm">
      <div className="flex items-center gap-2">
        <span className="h-2 w-2 rounded-full bg-emerald-500" />
        <span className="text-[#666]">
          <span className="font-semibold text-[#111]">{health.active_agents}</span> of {health.total_agents} agents active
        </span>
      </div>
      {health.unassigned_qualified > 0 && (
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-red-500" />
          <span className="text-red-600 font-medium">
            {health.unassigned_qualified} unassigned
          </span>
        </div>
      )}
      <div className="text-[#999]">
        Last routed: {formatTimeAgo(health.last_routed)}
      </div>
      {health.next_agent_name && (
        <div className="text-[#999]">
          Next lead: <span className="font-semibold text-[#111]">{health.next_agent_name}</span>
        </div>
      )}
    </div>
  );

  return (
    <div className={embedded ? "space-y-8" : "-m-4 sm:-m-6 lg:-m-8 min-h-screen bg-[#fafafa]"}>
      {!hasBrokerage && (
        <div className={embedded ? "" : "max-w-4xl mx-auto px-6 sm:px-8 lg:px-10 pt-6"}>
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
            We couldn&apos;t find a brokerage on your account yet. Finish onboarding to enable routing.
          </div>
        </div>
      )}
      {embedded ? (
        <div>
          <h2 className="text-base font-semibold text-foreground">How new leads are assigned</h2>
          <p className="text-[13px] text-muted-foreground mt-0.5">Control how new leads are distributed to your agents.</p>
          {healthLine}
        </div>
      ) : (
        <div className="border-b border-[#e8e8e8] bg-white">
          <div className="max-w-4xl mx-auto px-6 sm:px-8 lg:px-10 py-8 sm:py-10">
            <h1 className="text-[22px] font-display font-semibold tracking-tight text-[#111111]">Lead routing</h1>
            <p className="text-[13px] text-[#999] font-sans mt-1">Control how new leads are distributed to your agents.</p>
            {healthLine}
          </div>
        </div>
      )}

      <div className={embedded ? "space-y-8" : "max-w-4xl mx-auto px-6 sm:px-8 lg:px-10 py-8 sm:py-10 space-y-8"}>
        {isEssentials && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-800 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <Info className="h-4 w-4 text-amber-600 shrink-0" />
              <span>Round-robin and broker-only routing are available on your plan. Upgrade to Pro for rules-based routing.</span>
            </div>
            <a href="/app/billing" className="shrink-0 text-xs font-semibold bg-[#111] text-white px-4 py-2 rounded-lg hover:opacity-90 transition">
              Upgrade
            </a>
          </div>
        )}

        {dbFetchError && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">
            Failed to load data. Please try refreshing the page.
          </div>
        )}

        <div>
          <h2 className="text-lg font-semibold text-[#111] mb-1">How leads get assigned</h2>
          <p className="text-sm text-[#888] mb-5">Choose how incoming leads are assigned to your team.</p>

          <div className="grid gap-4 sm:grid-cols-3">
            {(Object.keys(modeConfig) as Mode[]).map((key) => {
              const cfg = modeConfig[key];
              const isSelected = mode === key;
              const isLocked = key === "rules-based" && !entitlements.canUseAdvancedRouting;
              const Icon = cfg.icon;

              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => !isLocked && setMode(key)}
                  disabled={isLocked}
                  className={cn(
                    "relative rounded-xl text-left transition-all duration-200 p-5 border-2",
                    isLocked && "opacity-50 cursor-not-allowed",
                    isSelected
                      ? "border-[#111] bg-white shadow-sm"
                      : "border-[#e8e8e8] bg-white hover:border-[#ccc] hover:shadow-sm"
                  )}
                >
                  <div className="flex items-center justify-between mb-3">
                    <div className={cn(
                      "h-10 w-10 rounded-xl flex items-center justify-center transition-all",
                      isSelected
                        ? "bg-[#111] text-white"
                        : "bg-[#f5f5f5] text-[#888]"
                    )}>
                      <Icon className="h-5 w-5" />
                    </div>
                    <div className="flex items-center gap-2">
                      {isLocked && (
                        <span className="rounded-full bg-[#f0f0f0] px-2.5 py-0.5 text-[10px] font-bold text-[#888] uppercase tracking-wide">Pro</span>
                      )}
                      {isSelected && (
                        <div className="h-6 w-6 rounded-full flex items-center justify-center bg-[#111] text-white">
                          <Check className="h-3.5 w-3.5" />
                        </div>
                      )}
                    </div>
                  </div>
                  <p className="font-semibold text-[15px] text-[#111]">{cfg.label}</p>
                  <p className="text-sm text-[#888] mt-1 leading-relaxed">{cfg.description}</p>
                </button>
              );
            })}
          </div>
        </div>

        {mode === "broker-only" && (
          <div className="rounded-xl border border-blue-200 bg-blue-50 p-6">
            <div className="flex items-start gap-3">
              <Inbox className="h-5 w-5 text-blue-600 mt-0.5 flex-shrink-0" />
              <div className="flex-1">
                <h3 className="font-semibold text-[15px] text-blue-900">Broker-Only Mode Active</h3>
                <p className="text-sm text-blue-800 mt-1.5 leading-relaxed">
                  All qualified leads will appear in your dashboard as unassigned. You can review each lead
                  and manually assign them to the right agent. This gives you full control over every lead assignment.
                </p>
                <p className="text-xs text-blue-600 mt-3">
                  Go to Dashboard → Leads to see unassigned leads and assign them.
                </p>
              </div>
            </div>
          </div>
        )}

        <CommitmentFlowToggle
          mode={mode}
          enabled={commitmentFlowByMode[mode]}
          globallyDisabled={!commitmentSystemEnabled}
          onChange={(next) =>
            setCommitmentFlowByMode((prev) => ({ ...prev, [mode]: next }))
          }
        />

        {mode === "rules-based" && (
          <div>
            <div className="flex items-center justify-between mb-1">
              <h2 className="text-lg font-semibold text-[#111]">Routing rules</h2>
              <span className="text-sm text-[#888] font-medium">
                {rules.length} rule{rules.length !== 1 ? "s" : ""}
              </span>
            </div>
            <p className="text-sm text-[#888] mb-5">
              Rules are evaluated top-to-bottom. The first matching rule assigns the lead to its target agent.
            </p>

            {rules.length > 0 && (
              <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleRuleDragEnd}>
                <SortableContext items={ruleIds} strategy={verticalListSortingStrategy}>
                  <div className="space-y-2 mb-4">
                    {rules.map((rule) => (
                      <SortableRuleRow
                        key={rule.id}
                        rule={rule}
                        agents={agents}
                        onEdit={() => {
                          setEditingRuleId(rule.id);
                          setEditingRule({
                            name: rule.name,
                            conditions: rule.conditions,
                            targetAgentId: rule.targetAgentId ?? undefined,
                          } as any);
                        }}
                        onDelete={() => handleDeleteRule(rule.id)}
                        onToggle={() => handleToggleRule(rule.id)}
                      />
                    ))}
                  </div>
                </SortableContext>
              </DndContext>
            )}

            {editingRule ? (
              <RuleEditor
                rule={editingRule}
                agents={agents}
                onSave={handleSaveRule}
                onCancel={() => { setEditingRule(null); setEditingRuleId(null); }}
                saving={ruleSaving}
              />
            ) : (
              <button
                type="button"
                onClick={() => {
                  setEditingRuleId(null);
                  setEditingRule({ conditions: [{ field: "source", operator: "equals", value: "" }] });
                }}
                className="w-full rounded-xl border-2 border-dashed border-[#ddd] p-5 text-sm text-[#888] hover:border-[#111] hover:text-[#111] transition-all flex items-center justify-center gap-2"
              >
                <Plus className="h-4 w-4" /> Add routing rule
              </button>
            )}

            <div className="mt-6 rounded-xl bg-[#f5f5f5] border border-[#e8e8e8] p-4">
              <label className="block text-sm font-semibold text-[#111] mb-2">Fallback (when no rules match)</label>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setFallbackMode("round-robin")}
                  className={cn(
                    "rounded-lg px-4 py-2 text-sm font-medium border transition-all",
                    fallbackMode === "round-robin"
                      ? "border-[#111] bg-[#111] text-white"
                      : "border-[#ddd] bg-white text-[#666] hover:border-[#111]"
                  )}
                >
                  Round Robin
                </button>
                <button
                  type="button"
                  onClick={() => setFallbackMode("broker-only")}
                  className={cn(
                    "rounded-lg px-4 py-2 text-sm font-medium border transition-all",
                    fallbackMode === "broker-only"
                      ? "border-[#111] bg-[#111] text-white"
                      : "border-[#ddd] bg-white text-[#666] hover:border-[#111]"
                  )}
                >
                  Broker-Only (Pond)
                </button>
              </div>
              <p className="text-xs text-[#888] mt-2">
                {fallbackMode === "round-robin"
                  ? "Unmatched leads will be distributed to agents via round-robin."
                  : "Unmatched leads will stay in your queue for manual assignment."}
              </p>
            </div>
          </div>
        )}

        {mode === "round-robin" && (
          <div>
            <div className="flex items-center justify-between mb-1">
              <h2 className="text-lg font-semibold text-[#111]">Agent Queue</h2>
              <span className="text-sm text-[#888] font-medium">
                {activeCount} active agent{activeCount !== 1 ? "s" : ""}
              </span>
            </div>
            <p className="text-sm text-[#888] mb-5">
              Live order uses each agent&apos;s active lead load first, then this saved priority.
            </p>

            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
              <SortableContext items={orderedIds} strategy={verticalListSortingStrategy}>
                <div className="space-y-2">
                  {orderedAgents.map((agent, idx) => (
                    <SortableAgentRow
                      key={agent.id}
                      agent={agent}
                      index={idx}
                    />
                  ))}
                </div>
              </SortableContext>
            </DndContext>
          </div>
        )}

        <div className="flex items-center gap-3">
          <Button
            onClick={handleSave}
            disabled={saving || !isDirty}
            size="lg"
            className={cn(
              "transition-all duration-200 rounded-xl px-6",
              isDirty
                ? "bg-[#111] hover:bg-[#222] text-white shadow-sm"
                : "bg-[#f0f0f0] text-[#999] cursor-not-allowed"
            )}
          >
            {saving ? (
              <span className="flex items-center gap-2">
                <RefreshCw className="h-4 w-4 animate-spin" />
                Saving...
              </span>
            ) : (
              "Save Changes"
            )}
          </Button>
          {isDirty && (
            <motion.span
              initial={{ opacity: 0, x: -5 }}
              animate={{ opacity: 1, x: 0 }}
              className="text-sm text-[#888] font-medium"
            >
              Unsaved changes
            </motion.span>
          )}
        </div>
      </div>
    </div>
  );
}
