import { describe, expect, it } from "vitest";
import { assessNegotiatedQuote, type QuotePolicy } from "@/domain/negotiated-quote-policy";

const policy: QuotePolicy = {
  businessId: "fixture-hq",
  currency: "USD",
  cataloguePriceMinor: 10000,
  verifiedCostMinor: 3000,
  minimumMarginBps: 6500,
  maximumDiscountBps: 2000,
  version: "v1",
};
const input = {
  policy,
  businessId: "fixture-hq",
  currency: "USD",
  policyVersion: "v1",
  proposedPriceMinor: 9000,
  requestedUnits: 2,
  availableUnits: 2,
};

describe("Negotiated quote eligibility", () => {
  it("returns a draft requiring reservation and separate authorization", () => {
    expect(assessNegotiatedQuote(input)).toEqual({
      eligible: true,
      totalMinor: 18000,
      requiresReservation: true,
      requiresExecutionAuthorization: true,
    });
  });
  it("rejects foreign scope, wrong currency and stale policies", () => {
    for (const change of [
      { businessId: "fixture-art" },
      { currency: "EUR" },
      { policyVersion: "old" },
    ]) {
      expect(assessNegotiatedQuote({ ...input, ...change }).eligible).toBe(false);
    }
  });
  it("rejects a discount within the discount cap but below the margin floor", () => {
    expect(assessNegotiatedQuote({ ...input, proposedPriceMinor: 8500 })).toEqual({
      eligible: false,
      reason: "margin_floor",
    });
    expect(assessNegotiatedQuote({ ...input, proposedPriceMinor: 7999 })).toEqual({
      eligible: false,
      reason: "discount_limit",
    });
  });
  it("enforces the exact integer boundary", () => {
    expect(assessNegotiatedQuote({ ...input, proposedPriceMinor: 8571 }).eligible).toBe(false);
    expect(assessNegotiatedQuote({ ...input, proposedPriceMinor: 8572 }).eligible).toBe(true);
  });
  it("rejects unverified costs, invalid amounts and unavailable stock", () => {
    expect(
      assessNegotiatedQuote({ ...input, policy: { ...policy, verifiedCostMinor: null } }).eligible,
    ).toBe(false);
    expect(assessNegotiatedQuote({ ...input, proposedPriceMinor: NaN }).eligible).toBe(false);
    expect(assessNegotiatedQuote({ ...input, proposedPriceMinor: 9000.5 }).eligible).toBe(false);
    expect(assessNegotiatedQuote({ ...input, availableUnits: 1 }).eligible).toBe(false);
  });
});
