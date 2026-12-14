import { describe, expect, it } from "vitest";
import { buildCatalogueEvidence, parseMinorUnits } from "@/domain/client-catalogue";
describe("Client catalogue", () => {
  it("uses integer minor units without accepting ambiguous prices", () => {
    expect(parseMinorUnits("1500.01")).toBe(150001);
    expect(parseMinorUnits("0.01")).toBe(1);
    for (const value of ["0", "-1", "1e3", "1.001", "1,500", "NaN"])
      expect(() => parseMinorUnits(value)).toThrow();
  });
  it("does not present draft or archived products and marks partial evidence", () => {
    const row = {
      id: "00000000-0000-4000-8000-000000000099",
      sku: "ART-1",
      title: "Art",
      details: "Medium",
      currency: "USD",
      price_minor: 150000,
      stock: 0,
      state: "available",
      revision: 1,
    };
    const evidence = buildCatalogueEvidence([row, { ...row, state: "draft" }], 2);
    expect(evidence.complete).toBe(false);
    expect(evidence.products).toHaveLength(1);
    expect(evidence.products[0]?.recordedStock).toBe(0);
  });
});
