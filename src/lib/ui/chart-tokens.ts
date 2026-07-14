/**
 * Chart palette — single source of truth for Recharts colors across
 * the in-app analytics surfaces (Task #196).
 *
 * Why this exists:
 *   Recharts passes color values straight through to SVG presentation
 *   attributes (`fill`, `stroke`) which do NOT resolve `var(--token)`
 *   the way CSS properties do. To stay token-driven we centralize the
 *   palette here and expose the same values as CSS variables in
 *   `globals.css` so designers can inspect them too.
 *
 * To change a chart color, edit BOTH this file and the matching
 * `--chart-*` variable in `src/app/globals.css`.
 */

export const CHART_PALETTE = {
  // Categorical palette (used by COLORS / pie / bar gradients)
  blue: "#3b82f6",
  blueSoft: "#60a5fa",
  green: "#10b981",
  greenSoft: "#34d399",
  amber: "#f59e0b",
  amberSoft: "#fbbf24",
  violet: "#8b5cf6",
  violetSoft: "#a78bfa",
  rose: "#f43f5e",
  roseSoft: "#fb7185",
  cyan: "#06b6d4",
  cyanSoft: "#22d3ee",
  sky: "#0ea5e9",
  emerald: "#059669",

  // Chart chrome — neutrals tuned to match the theme's border /
  // muted-foreground tokens at light-mode contrast.
  grid: "#f0f0f0",
  axisLine: "#e8e8e8",
  axisText: "#999999",
  surface: "#ffffff",
} as const;

/**
 * Categorical color order for unlabeled series (pie slices, source
 * rows, etc.). Kept in sync with the gradient stops below.
 */
export const CHART_COLORS: readonly string[] = [
  CHART_PALETTE.blue,
  CHART_PALETTE.green,
  CHART_PALETTE.amber,
  CHART_PALETTE.violet,
  CHART_PALETTE.rose,
  CHART_PALETTE.cyan,
];

export const CHART_BAR_GRADIENTS: readonly { start: string; end: string }[] = [
  { start: CHART_PALETTE.blue, end: CHART_PALETTE.blueSoft },
  { start: CHART_PALETTE.green, end: CHART_PALETTE.greenSoft },
  { start: CHART_PALETTE.amber, end: CHART_PALETTE.amberSoft },
  { start: CHART_PALETTE.violet, end: CHART_PALETTE.violetSoft },
  { start: CHART_PALETTE.rose, end: CHART_PALETTE.roseSoft },
  { start: CHART_PALETTE.cyan, end: CHART_PALETTE.cyanSoft },
];
