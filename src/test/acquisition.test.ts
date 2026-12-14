import { describe, it, expect } from "vitest";
import {
  parseAcquisitionPaste,
  acquisitionColumns,
  scoreProspectQualification,
} from "@/domain/acquisition";
describe("Acquisition evidence", () => {
  it("parses reviewed spreadsheet rows and rejects incomplete evidence", () => {
    const header = acquisitionColumns.join("\t");
    const row = [
      "Fixture",
      "fixture.example",
      "sales@fixture.example",
      "https://fixture.example",
      "https://fixture.example/contact",
      "ecommerce",
      "wow_reel",
      "Documented creative opportunity",
      "5",
      "4",
      "Reviewed campaign evidence",
    ].join("\t");
    expect(parseAcquisitionPaste(header + "\n" + row)[0]?.designScore).toBe(5);
    expect(() =>
      parseAcquisitionPaste(header + "\n" + row.replace("https://fixture.example/contact", "")),
    ).toThrow();
  });
});

describe("Owner-reviewed prospect qualification", () => {
  it("qualifies only when evidence score and offer economics both pass", () => {
    expect(
      scoreProspectQualification({
        designScore: 3,
        opportunityScore: 3,
        offerSegment: "ecommerce",
        prospectSegment: "ecommerce",
        priceUsdCents: 149000,
        estimatedInternalCostCents: 40000,
      }),
    ).toEqual({ fitScore: 5, total: 11, profitable: true, qualified: true });
  });

  it("applies a lower fit score to cross-segment offers", () => {
    const result = scoreProspectQualification({
      designScore: 4,
      opportunityScore: 3,
      offerSegment: "any",
      prospectSegment: "saas",
      priceUsdCents: 100000,
      estimatedInternalCostCents: 20000,
    });
    expect(result.fitScore).toBe(4);
    expect(result.qualified).toBe(false);
  });

  it("never qualifies an offer with unknown or negative margin", () => {
    for (const cost of [null, 100000, 120000]) {
      const result = scoreProspectQualification({
        designScore: 5,
        opportunityScore: 5,
        offerSegment: "ecommerce",
        prospectSegment: "ecommerce",
        priceUsdCents: 100000,
        estimatedInternalCostCents: cost,
      });
      expect(result.qualified).toBe(false);
    }
  });
});
