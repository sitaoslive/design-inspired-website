import { describe, expect, it } from "vitest";
import { n8nPolicyInput } from "@/domain/n8n-reviewed-policy";

const reviewed = {
  kind: "demo.generate",
  revision: 0,
  enabled: true,
  maxCostCents: 100,
  evidence: "Reviewed workflow cost calculation",
  reviewed: true,
};

describe("n8n reviewed cost policy contract", () => {
  it("accepts a reviewed positive integer ceiling", () => {
    expect(n8nPolicyInput.safeParse(reviewed).success).toBe(true);
  });
  it("rejects invalid or unreviewed authority", () => {
    for (const patch of [
      { kind: "engine.monthly" },
      { reviewed: false },
      { maxCostCents: 0 },
      { maxCostCents: 1.5 },
      { maxCostCents: 1000001 },
      { revision: -1 },
      { evidence: "short" },
    ]) {
      expect(n8nPolicyInput.safeParse({ ...reviewed, ...patch }).success).toBe(false);
    }
  });
});
