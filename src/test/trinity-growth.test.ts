import { describe, expect, it } from "vitest";
import { assessOfferReadiness, growthNextAction, GROWTH_PILOTS } from "@/domain/trinity-growth";

describe("Trinity owner commercial intelligence", () => {
  it("never certifies a checkout from configuration alone", () => {
    const result = assessOfferReadiness({
      active: true,
      priceCents: 2700,
      costCents: 300,
      mappedPrice: true,
      deliverables: 1,
      workflowSteps: 3,
    });
    expect(result.configurationComplete).toBe(true);
    expect(result.liveVerified).toBe(false);
  });
  it("blocks inactive, uncosted and unmapped drafts", () => {
    const result = assessOfferReadiness({
      active: false,
      priceCents: 2700,
      costCents: null,
      mappedPrice: false,
      deliverables: 1,
      workflowSteps: 3,
    });
    expect(result.configurationComplete).toBe(false);
    expect(result.blockers).toHaveLength(3);
  });
  it("prioritizes outstanding replies and unresolved operations over new acquisition", () => {
    const facts = {
      uncertain: 0,
      overdue: 0,
      replies: 1,
      drafts: 2,
      qualified: 3,
      configuredOffers: 1,
    };
    expect(growthNextAction(facts)).toContain("interested prospects");
    expect(growthNextAction({ ...facts, uncertain: 1 })).toContain("Reconcile");
  });
  it("keeps pilot product codes distinct and prices explicitly low-ticket", () => {
    expect(new Set(GROWTH_PILOTS.map((p) => p.code)).size).toBe(GROWTH_PILOTS.length);
    expect(GROWTH_PILOTS.every((p) => p.priceCents <= 10000)).toBe(true);
  });
});
