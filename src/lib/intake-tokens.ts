import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { brokerages } from "@/lib/db/schema";

const ALPHABET = "ABCDEFGHJKMNPQRSTVWXYZ23456789";

export function generatePublicIntakeToken(length = 12): string {
  const bytes = randomBytes(length);
  let out = "";
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length];
  return out;
}

export async function ensureBrokeragePublicIntakeToken(brokerageId: string): Promise<string> {
  const [existing] = await db
    .select({ token: brokerages.publicIntakeToken })
    .from(brokerages)
    .where(eq(brokerages.id, brokerageId))
    .limit(1);

  if (existing?.token) return existing.token;
  return rotateBrokeragePublicIntakeToken(brokerageId);
}

export async function rotateBrokeragePublicIntakeToken(brokerageId: string): Promise<string> {
  for (let i = 0; i < 8; i++) {
    const token = generatePublicIntakeToken();
    try {
      const [updated] = await db
        .update(brokerages)
        .set({ publicIntakeToken: token, updatedAt: new Date() })
        .where(eq(brokerages.id, brokerageId))
        .returning({ token: brokerages.publicIntakeToken });
      if (updated?.token) return updated.token;
      throw new Error("Brokerage not found");
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (!/unique|duplicate/i.test(message) || i === 7) throw err;
    }
  }
  throw new Error("Could not generate a unique lead intake token");
}
