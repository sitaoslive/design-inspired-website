import { describe, expect, it } from "vitest";
import { sprintBriefSchema, sprintResultSchema, sprintAsText } from "@/domain/content-sprint";

const day = (n: number) => ({
  day: n,
  format: "Short video",
  hook: "Show the real product",
  script: "Demonstrate the product and explain its use.",
  caption: "Discover the product.",
  visualDirection: "Use a close-up of the real product.",
  callToAction: "Explore the product page.",
  metric: "Qualified website visits",
});
const result = {
  positioning: "A distinct product story.",
  audienceInsight: "Customers value a clear demonstration.",
  days: Array.from({ length: 7 }, (_, index) => day(index + 1)),
  experiment: "Compare two opening hooks and count visits.",
};

describe("Content Sprint delivery contract", () => {
  it("requires exactly seven ordered days with real deliverable fields", () => {
    expect(sprintResultSchema.safeParse(result).success).toBe(true);
    expect(sprintResultSchema.safeParse({ ...result, days: result.days.slice(0, 6) }).success).toBe(
      false,
    );
    expect(
      sprintResultSchema.safeParse({ ...result, days: result.days.map(() => day(1)) }).success,
    ).toBe(false);
    expect(sprintAsText(sprintResultSchema.parse(result))).toContain("DAY 7");
  });
  it("rejects unbounded or invented brief fields", () => {
    expect(
      sprintBriefSchema.safeParse({
        business: "Brand",
        audience: "Local buyers",
        offer: "Coffee products",
        goal: "more_sales",
        channel: "instagram",
        language: "en",
        facts: "",
        price: 1,
      }).success,
    ).toBe(false);
  });
});
