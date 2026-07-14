// Lightweight, SSR-safe marketing event tracking. Pushes events to the GTM
// dataLayer when a container is present (NEXT_PUBLIC_GTM_ID set); otherwise it
// safely no-ops. Event names are typed so the funnel stays consistent across
// the marketing site (demo → booking → calculator → capture).

export type MarketingEvent =
  | "demo_started"
  | "demo_text_sent"
  | "demo_error"
  | "booking_opened"
  | "calc_completed"
  | "email_captured"
  | "cta_click";

declare global {
  interface Window {
    dataLayer?: Record<string, unknown>[];
  }
}

export function track(event: MarketingEvent, params: Record<string, unknown> = {}): void {
  if (typeof window === "undefined") return;
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({ event, ...params });
}
