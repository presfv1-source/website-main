/**
 * LeadHandler.ai design system
 * Premium dashboard aesthetic — monochrome base with semantic color accents.
 */

export const CONTAINER = "w-full max-w-6xl mx-auto";
export const CONTAINER_NARROW = "w-full max-w-2xl mx-auto";
export const CONTAINER_WIDE = "w-full max-w-7xl mx-auto";

export const PAGE_PADDING = "px-4 sm:px-6 lg:px-8";
export const PAGE_SECTION_GAP = "space-y-6 sm:space-y-8";

export const PAGE_HEADER =
  "flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4";
export const PAGE_TITLE = "text-2xl font-semibold tracking-tight text-foreground sm:text-3xl";
export const PAGE_SUBTITLE = "text-sm text-muted-foreground sm:text-base";
export const PAGE_HEADER_ACTIONS = "flex flex-wrap items-center gap-2 shrink-0";

export const SPACE = {
  xs: "gap-1",
  sm: "gap-2",
  md: "gap-4",
  lg: "gap-6",
  xl: "gap-8",
} as const;

export const PADDING = {
  card: "p-4 sm:p-6",
  cardHeader: "px-4 sm:px-6 pt-4 sm:pt-6",
  cardContent: "px-4 sm:px-6 pb-4 sm:pb-6",
  section: "p-4 sm:p-6 lg:p-8",
} as const;

export const TYPO = {
  h1: "text-2xl font-semibold tracking-tight text-foreground sm:text-3xl",
  h2: "text-xl font-semibold tracking-tight text-foreground sm:text-2xl",
  h3: "text-lg font-semibold text-foreground",
  body: "text-sm sm:text-base text-foreground",
  bodySmall: "text-sm text-foreground",
  muted: "text-sm text-muted-foreground",
  mutedSmall: "text-xs text-muted-foreground",
} as const;

export const SECTION_CARD = "rounded-2xl border border-[#e8e8e8] bg-white shadow-sm";
export const SECTION_CARD_HEADER =
  "flex flex-row flex-wrap items-center justify-between gap-2 border-b border-[#f0f0f0] px-5 py-4 sm:px-6";
export const SECTION_CARD_BODY = "p-5 sm:p-6";

export const METRIC_CARD =
  "rounded-2xl border border-[#e8e8e8] bg-white p-4 sm:p-5 shadow-sm";
export const METRIC_LABEL = "text-sm font-medium text-muted-foreground";
export const METRIC_VALUE = "text-2xl font-bold text-foreground mt-1";
export const METRIC_TREND_POSITIVE = "text-xs text-emerald-600 mt-1";
export const METRIC_TREND_NEGATIVE = "text-xs text-red-600 mt-1";

export const EMPTY_STATE =
  "flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#d4d4d4] bg-[#fafafa] p-8 sm:p-12 text-center";
export const EMPTY_STATE_ICON = "size-12 text-[#b0b0b0] mb-4";
export const EMPTY_STATE_TITLE = "text-lg font-semibold text-[#333]";
export const EMPTY_STATE_DESCRIPTION = "mt-2 text-sm text-[#888] max-w-sm";

export const RESPONSIVE_LIST_BREAKPOINT = "md";

export const ACCENT = {
  blue: {
    bg: "bg-blue-50",
    text: "text-blue-600",
    border: "border-blue-200",
    fill: "#3b82f6",
    gradient: "from-blue-500 to-blue-600",
    light: "#dbeafe",
    hex: "#3b82f6",
    iconBg: "bg-blue-50",
    iconText: "text-blue-500",
  },
  green: {
    bg: "bg-emerald-50",
    text: "text-emerald-600",
    border: "border-emerald-200",
    fill: "#10b981",
    gradient: "from-emerald-500 to-emerald-600",
    light: "#d1fae5",
    hex: "#10b981",
    iconBg: "bg-emerald-50",
    iconText: "text-emerald-500",
  },
  amber: {
    bg: "bg-amber-50",
    text: "text-amber-600",
    border: "border-amber-200",
    fill: "#f59e0b",
    gradient: "from-amber-500 to-amber-600",
    light: "#fef3c7",
    hex: "#f59e0b",
    iconBg: "bg-amber-50",
    iconText: "text-amber-500",
  },
  purple: {
    bg: "bg-purple-50",
    text: "text-purple-600",
    border: "border-purple-200",
    fill: "#8b5cf6",
    gradient: "from-purple-500 to-purple-600",
    light: "#ede9fe",
    hex: "#8b5cf6",
    iconBg: "bg-purple-50",
    iconText: "text-purple-500",
  },
  rose: {
    bg: "bg-rose-50",
    text: "text-rose-600",
    border: "border-rose-200",
    fill: "#f43f5e",
    gradient: "from-rose-500 to-rose-600",
    light: "#ffe4e6",
    hex: "#f43f5e",
    iconBg: "bg-rose-50",
    iconText: "text-rose-500",
  },
} as const;

export type AccentColor = keyof typeof ACCENT;

export const ELEVATION = {
  sm: "shadow-[0_1px_3px_rgba(0,0,0,0.04),0_1px_2px_rgba(0,0,0,0.02)]",
  md: "shadow-[0_4px_12px_rgba(0,0,0,0.05),0_1px_3px_rgba(0,0,0,0.03)]",
  lg: "shadow-[0_8px_30px_rgba(0,0,0,0.08),0_2px_6px_rgba(0,0,0,0.04)]",
  glow: "shadow-[0_0_20px_rgba(0,0,0,0.06)]",
} as const;

export const CARD_BASE = "bg-white rounded-2xl border border-[#e5e5e5] overflow-hidden";
export const CARD_HOVER = "transition-all duration-300 hover:border-[#d0d0d0] hover:shadow-[0_4px_16px_rgba(0,0,0,0.06)] hover:-translate-y-[1px]";

export const CHART = {
  tooltip: "bg-[#1a1a1a] text-white text-xs rounded-lg px-3 py-2 shadow-xl border border-white/10",
  grid: "stroke-[#f0f0f0]",
  axis: "text-xs fill-[#999] font-medium",
  bar: {
    radius: [6, 6, 0, 0] as [number, number, number, number],
  },
} as const;

export function avatarColor(name: string): string {
  const colors = ["#3b82f6", "#10b981", "#f59e0b", "#8b5cf6", "#f43f5e", "#06b6d4", "#ec4899", "#6366f1"];
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
  return colors[Math.abs(hash) % colors.length];
}

export const SHIMMER = "relative overflow-hidden before:absolute before:inset-0 before:bg-gradient-to-r before:from-transparent before:via-white/60 before:to-transparent before:animate-[shimmer_1.5s_infinite] bg-[#f0f0f0] rounded-lg";

export const STATUS_COLORS: Record<string, { bg: string; text: string; dot: string }> = {
  new: { bg: "bg-blue-50", text: "text-blue-700", dot: "bg-blue-500" },
  contacted: { bg: "bg-yellow-50", text: "text-yellow-700", dot: "bg-yellow-500" },
  qualifying: { bg: "bg-orange-50", text: "text-orange-700", dot: "bg-orange-500" },
  qualified: { bg: "bg-green-50", text: "text-green-700", dot: "bg-green-500" },
  assigned: { bg: "bg-purple-50", text: "text-purple-700", dot: "bg-purple-500" },
  needs_action: { bg: "bg-amber-50", text: "text-amber-700", dot: "bg-amber-500" },
  human_review: { bg: "bg-amber-50", text: "text-amber-700", dot: "bg-amber-500" },
  converted: { bg: "bg-teal-50", text: "text-teal-700", dot: "bg-teal-500" },
  appointment: { bg: "bg-cyan-50", text: "text-cyan-700", dot: "bg-cyan-500" },
  dead: { bg: "bg-gray-100", text: "text-gray-600", dot: "bg-gray-400" },
  handed_off: { bg: "bg-indigo-50", text: "text-indigo-700", dot: "bg-indigo-500" },
  closed: { bg: "bg-emerald-50", text: "text-emerald-700", dot: "bg-emerald-500" },
  lost: { bg: "bg-slate-100", text: "text-slate-600", dot: "bg-slate-400" },
  do_not_contact: { bg: "bg-red-100", text: "text-red-800", dot: "bg-red-500" },
};

export function getStatusStyle(status: string) {
  return STATUS_COLORS[status] ?? STATUS_COLORS.new;
}
