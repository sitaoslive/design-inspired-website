import { describe, expect, it } from "vitest";
import { commercialConciergeReply } from "@/domain/concierge-commerce";
import { canReplyWithinWindow, isOptOut } from "@/domain/agency-inbox";

const base = {
  channel: "instagram" as const,
  origin: "https://trinityai.studio",
  products: [
    { code: "website_express", name: "Website Express", scope: "HTML", priceCents: 19700 },
    { code: "social_starter", name: "Brand Content Starter", scope: "Content", priceCents: 2700 },
  ],
};
describe("Concierge guarded commerce", () => {
  it("quotes only active products and never promises hosting", () => {
    expect(commercialConciergeReply({ ...base, text: "how much for a website?" })).toContain(
      "$197.00 USD",
    );
    expect(commercialConciergeReply({ ...base, text: "how much for a website?" })).toContain(
      "hosting and domain aren't included",
    );
    expect(commercialConciergeReply({ ...base, products: [], text: "buy website" })).toBeNull();
  });
  it("offers smaller scope without discount and excludes complex requests", () => {
    expect(commercialConciergeReply({ ...base, text: "my budget is $40" })).toContain(
      "Brand Content Starter",
    );
    expect(commercialConciergeReply({ ...base, text: "my budget is $40" })).not.toContain(
      "Website Express",
    );
    expect(commercialConciergeReply({ ...base, text: "refund my website" })).toBeNull();
    expect(
      commercialConciergeReply({ ...base, channel: "instagram_comment", text: "buy website" }),
    ).toBeNull();
  });
  it("respects message timing and opt-outs", () => {
    expect(isOptOut("NO ME ESCRIBAS!")).toBe(true);
    expect(
      canReplyWithinWindow("2026-12-14T00:00:00+00:00", Date.parse("2026-12-15T00:00:00Z")),
    ).toBe(false);
  });
});
