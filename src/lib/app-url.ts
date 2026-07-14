const FALLBACK = "https://leadhandler.ai";

let warned = false;

export function getAppUrl(): string {
  const raw = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (raw && raw.length > 0) {
    return raw.replace(/\/+$/, "");
  }
  if (process.env.NODE_ENV !== "production") {
    throw new Error(
      "[app-url] NEXT_PUBLIC_APP_URL is required in non-production environments. Set it in your .env so deep links resolve to the right host.",
    );
  }
  if (!warned) {
    console.error(
      "[app-url] NEXT_PUBLIC_APP_URL is not set — falling back to https://leadhandler.ai. Deep links may resolve to the wrong host.",
    );
    warned = true;
  }
  return FALLBACK;
}

export function appUrl(path = "/"): string {
  const base = getAppUrl();
  if (!path) return base;
  if (path.startsWith("http://") || path.startsWith("https://")) return path;
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return `${base}${normalized}`;
}
