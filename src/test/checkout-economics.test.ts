import { describe, expect, it } from "vitest";
import { checkoutMarginPolicy, verifyCheckoutEconomics } from "@/domain/checkout-economics";

describe("Checkout financial protection", () => {
  it("defaults to the existing revenue planning margin and accepts explicit basis points", () => {
    expect(checkoutMarginPolicy(undefined)).toBe(6500);
    expect(checkoutMarginPolicy("5000")).toBe(5000);
    for (const bad of ["", " 6500", "65.0", "-1", "10000", "NaN"]) {
      expect(() => checkoutMarginPolicy(bad)).toThrow();
    }
  });
  it("accepts the exact margin boundary without floating-point rounding", () => {
    expect(
      verifyCheckoutEconomics({ priceCents: 10000, costCents: 3500, minimumMarginBps: 6500 }),
    ).toEqual({ priceCents: 10000, costCents: 3500 });
    expect(() =>
      verifyCheckoutEconomics({ priceCents: 10000, costCents: 3501, minimumMarginBps: 6500 }),
    ).toThrow("below");
  });
  it("fails closed for unknown, malformed, or negative cost", () => {
    for (const costCents of [null, undefined, "3000", -1, 0.5, NaN]) {
      expect(() =>
        verifyCheckoutEconomics({ priceCents: 10000, costCents, minimumMarginBps: 6500 }),
      ).toThrow();
    }
  });
  it("rejects loss-making offers even with a zero margin requirement", () => {
    expect(() =>
      verifyCheckoutEconomics({ priceCents: 100, costCents: 101, minimumMarginBps: 0 }),
    ).toThrow("below");
  });
});
