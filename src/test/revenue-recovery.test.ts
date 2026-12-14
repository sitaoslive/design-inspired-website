import { describe, expect, it } from "vitest";
import { planRevenueRecovery, analyzeRevenueGap, revenueOfferMargin } from "@/domain/revenue-agent";
describe("Revenue recovery", () => {
  it("does not invent capacity", () => {
    expect(planRevenueRecovery({ gapCents: 4000000, availableUnits: {} }).uncoveredGapCents).toBe(
      4000000,
    );
  });
  it("respects capacity and requires approval", () => {
    const plan = planRevenueRecovery({ gapCents: 4000000, availableUnits: { wow_reel: 2 } });
    expect(plan.allocations[0]?.units).toBe(2);
    expect(plan.potentialRevenueCents).toBe(99400);
    expect(plan.uncoveredGapCents).toBe(3900600);
    expect(plan.requiresApproval).toBe(true);
  });
  it("rejects invalid capacity", () =>
    expect(() =>
      planRevenueRecovery({ gapCents: 100, availableUnits: { wow_reel: -1 } }),
    ).toThrow());
});

describe("Owner-configured commercial data", () => {
  const catalogue = [
    { code: "custom", name: "Custom", priceUsdCents: 100000, estimatedInternalCostCents: 20000 },
    {
      code: "unknown",
      name: "Unknown cost",
      priceUsdCents: 200000,
      estimatedInternalCostCents: null,
    },
  ];
  it("uses approved offers and the editable revenue target", () => {
    const gap = analyzeRevenueGap({
      collectedMonthCents: 100000,
      activeMrrCents: 0,
      repliesWaiting: 0,
      wowUpgradeEligibleCount: 0,
      targetCents: 500000,
      catalogue,
    });
    expect(gap.gapCents).toBe(400000);
    expect(gap.recommendedMix.map((o) => o.code)).toEqual(["custom", "unknown"]);
    expect(gap.recommendedMix[1]?.marginPct).toBeNull();
  });
  it("excludes services without approved cost estimates", () => {
    const plan = planRevenueRecovery({
      gapCents: 400000,
      availableUnits: { custom: 2, unknown: 10 },
      catalogue,
    });
    expect(plan.potentialRevenueCents).toBe(200000);
    expect(plan.uncoveredGapCents).toBe(200000);
    expect(plan.allocations.map((a) => a.code)).toEqual(["custom"]);
  });
});

describe("Revenue and margin integrity", () => {
  it("does not round an under-margin offer up into eligibility", () => {
    const offer = {
      code: "below",
      name: "Below threshold",
      priceUsdCents: 10000,
      estimatedInternalCostCents: 3501,
    };
    expect(revenueOfferMargin(offer)).toBe(64);
    expect(
      planRevenueRecovery({ gapCents: 10000, availableUnits: { below: 1 }, catalogue: [offer] })
        .allocations,
    ).toEqual([]);
    expect(revenueOfferMargin({ ...offer, estimatedInternalCostCents: -1 })).toBeNull();
  });
  it("accounts for negative net revenue and prioritizes recorded waiting replies", () => {
    const result = analyzeRevenueGap({
      collectedMonthCents: -1000,
      activeMrrCents: 0,
      repliesWaiting: 2,
      wowUpgradeEligibleCount: 0,
      targetCents: 10000,
      catalogue: [],
    });
    expect(result.gapCents).toBe(11000);
    expect(result.attainmentPct).toBe(0);
    expect(result.recoveryActions[0]).toContain("2 waiting prospect");
  });
});
