import { db } from "@/lib/db";
import { platformSettings } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { encrypt, decrypt } from "@/lib/encryption";

const CACHE_TTL_MS = 60_000;
type CacheEntry = { value: string | null; expiresAt: number };
const cache = new Map<string, CacheEntry>();

export async function getPlatformSetting(key: string): Promise<string | null> {
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  const [row] = await db
    .select({ valueEnc: platformSettings.valueEnc })
    .from(platformSettings)
    .where(eq(platformSettings.key, key))
    .limit(1);

  let value: string | null = null;
  if (row?.valueEnc) {
    try {
      value = decrypt(row.valueEnc);
    } catch (err) {
      console.error(`[platform-settings] decrypt failed for key=${key}:`, err);
      value = null;
    }
  }
  cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
  return value;
}

export async function setPlatformSetting(
  key: string,
  value: string,
  updatedByUserId?: string
): Promise<void> {
  const valueEnc = encrypt(value);
  await db
    .insert(platformSettings)
    .values({ key, valueEnc, updatedByUserId: updatedByUserId ?? null, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: platformSettings.key,
      set: { valueEnc, updatedByUserId: updatedByUserId ?? null, updatedAt: new Date() },
    });
  cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
}

export async function deletePlatformSetting(key: string): Promise<void> {
  await db.delete(platformSettings).where(eq(platformSettings.key, key));
  cache.delete(key);
}

export function invalidatePlatformSettingCache(key?: string): void {
  if (key) cache.delete(key);
  else cache.clear();
}

export const PLATFORM_SETTING_KEYS = {
  GOOGLE_CLIENT_ID: "google_oauth_client_id",
  GOOGLE_CLIENT_SECRET: "google_oauth_client_secret",
  GOOGLE_REDIRECT_URI: "google_oauth_redirect_uri",
} as const;
