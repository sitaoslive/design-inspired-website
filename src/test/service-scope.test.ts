import { describe, it, expect } from "vitest";
import { buildSixSlideProposal, serviceScopeSnapshotSchema } from "@/domain/proposal";
describe("Service scope proposals", () => {
  const scope = {
    offerCode: "custom",
    offerName: "Custom film",
    description: "A product launch film",
    deliverables: ["One 30-second film"],
    intakeRequirements: ["Approved logo"],
    priceCents: 150000,
    creditCents: 0,
    billing: "monthly" as const,
    deliveryDays: 7,
    revisionRounds: 2,
  };
  it("uses approved deliverables, intake and recurring billing", () => {
    const saved = serviceScopeSnapshotSchema.parse(scope);
    const slides = buildSixSlideProposal({
      companyName: "Example",
      domain: "example.com",
      visibleOpportunity: null,
      ...saved,
      netPriceFormatted: "$1,500",
      checkoutUrl: null,
    });
    expect(slides[3]?.bullets).toContain("One 30-second film");
    expect(slides[4]?.bullets).toContain("Required: Approved logo");
    expect(slides[5]?.subtitle).toContain("/ month");
  });
  it("rejects invalid commercial totals", () =>
    expect(() =>
      serviceScopeSnapshotSchema.parse({ ...scope, creditCents: scope.priceCents }),
    ).toThrow());
  it("does not invent missing scope", () => {
    const slides = buildSixSlideProposal({
      companyName: "Example",
      domain: "example.com",
      visibleOpportunity: null,
      offerName: "Custom",
      deliveryDays: null,
      revisionRounds: 1,
      netPriceFormatted: "$500",
      checkoutUrl: null,
    });
    expect(slides[3]?.bullets).toContain("Specific deliverables to be agreed before purchase.");
    expect(JSON.stringify(slides)).not.toContain("Full commercial ownership");
  });
});
