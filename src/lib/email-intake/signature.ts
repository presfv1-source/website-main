import { createHmac, timingSafeEqual } from "node:crypto";

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

function header(headers: { get(name: string): string | null }, names: string[]): string | null {
  for (const name of names) {
    const value = headers.get(name);
    if (value) return value;
  }
  return null;
}

export function verifyResendInboundSignature(
  rawBody: string,
  headers: { get(name: string): string | null },
  secret = process.env.RESEND_INBOUND_SIGNING_SECRET ?? "",
): boolean {
  if (!secret) return false;

  const id = header(headers, ["svix-id", "webhook-id"]);
  const timestamp = header(headers, ["svix-timestamp", "webhook-timestamp"]);
  const signature = header(headers, ["svix-signature", "webhook-signature"]);
  if (!id || !timestamp || !signature) return false;

  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) return false;
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSeconds - ts) > 5 * 60) return false;

  const key = secret.startsWith("whsec_")
    ? Buffer.from(secret.slice("whsec_".length), "base64")
    : Buffer.from(secret, "utf8");
  const expected = createHmac("sha256", key)
    .update(`${id}.${timestamp}.${rawBody}`)
    .digest("base64");

  return signature
    .split(" ")
    .map((part) => part.split(",").pop() ?? "")
    .some((candidate) => safeEqual(candidate, expected));
}
