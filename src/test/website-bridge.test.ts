import { describe, expect, it } from "vitest";
import { websiteBridgeSchema, websiteBridgeEnabled } from "@/domain/website-bridge";
import { signHmac, verifyHmac } from "@/lib/hmac";

describe("Trinity Ad bridge authority", () => {
  const payload = {
    source: "trinity_ad",
    requestId: "00000000-0000-4000-8000-000000000099",
    name: "Fixture",
    email: "fixture@example.com",
    topic: "Website",
    message: "A private inbound enquiry",
    attribution: { utm_source: "instagram" },
  };
  it("rejects arbitrary workspace or action authority and requires a stable ID", () => {
    expect(websiteBridgeSchema.safeParse(payload).success).toBe(true);
    expect(websiteBridgeSchema.safeParse({ ...payload, workspaceId: "foreign" }).success).toBe(
      false,
    );
    expect(websiteBridgeSchema.safeParse({ ...payload, requestId: "not-an-id" }).success).toBe(
      false,
    );
    expect(websiteBridgeEnabled({ enabled: "true", secret: "short", owner: "owner" })).toBe(false);
  });
  it("requires a recent untampered signature", async () => {
    const raw = JSON.stringify(payload);
    const signature = await signHmac(raw, "fixture-secret", 1000);
    expect(await verifyHmac(signature, raw, "fixture-secret", 300, 1001)).toBe(true);
    expect(await verifyHmac(signature, raw + " ", "fixture-secret", 300, 1001)).toBe(false);
    expect(await verifyHmac(signature, raw, "fixture-secret", 300, 1400)).toBe(false);
  });
});
