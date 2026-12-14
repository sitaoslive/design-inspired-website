import { describe, expect, it } from "vitest";
import { planRevenueRecovery } from "@/domain/revenue-agent";
describe("Revenue recovery", () => {
 it("does not invent capacity", () => {
  expect(planRevenueRecovery({gapCents:4000000,availableUnits:{}}).uncoveredGapCents).toBe(4000000);
 });
 it("respects capacity and requires approval", () => {
  const plan=planRevenueRecovery({gapCents:4000000,availableUnits:{wow_reel:2}});
  expect(plan.allocations[0]?.units).toBe(2);
  expect(plan.potentialRevenueCents).toBe(99400);
  expect(plan.uncoveredGapCents).toBe(3900600);
  expect(plan.requiresApproval).toBe(true);
 });
 it("rejects invalid capacity",()=>expect(()=>planRevenueRecovery({gapCents:100,availableUnits:{wow_reel:-1}})).toThrow());
});
