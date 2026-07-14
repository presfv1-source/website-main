import { describe, expect, it } from "vitest";
import { extractFubAccountId } from "@/lib/integrations/fub-identity";

describe("Follow Up Boss account identity", () => {
  it("accepts known scalar account shapes", () => {
    expect(extractFubAccountId({ account: { id: 123 } })).toBe("123");
    expect(extractFubAccountId({ account: { anchorId: "anchor-7" } })).toBe("anchor-7");
    expect(extractFubAccountId({ accountId: "account-9" })).toBe("account-9");
    expect(extractFubAccountId({ account: "legacy-account" })).toBe("legacy-account");
  });

  it("never stringifies an unknown object-shaped account", () => {
    expect(extractFubAccountId({ account: { name: "Brokerage" } })).toBeNull();
    expect(extractFubAccountId({ account: true })).toBeNull();
    expect(extractFubAccountId(null)).toBeNull();
  });
});
