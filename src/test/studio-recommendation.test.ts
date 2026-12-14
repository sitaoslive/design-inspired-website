import { describe, expect, it } from "vitest";
import { AUTO_STUDIO, planInputSchema, planSchema } from "@/lib/plan-schema";

const plan = {
  bestFit: {
    studio: "Cinema Studio",
    explanation: "A product film needs scene-by-scene cinematic storytelling.",
  },
  title: "Product launch",
  summary: "A cinematic product film.",
  concept: "Show the product in use.",
  recommendedStudios: [],
  phases: [],
  referenceInsights: [],
  nextStep: "Refine your concept.",
};

describe("Studio recommendation", () => {
  it("lets visitors describe a project without choosing a studio", () => {
    expect(
      planInputSchema.safeParse({
        brand: "Nomad",
        goals: "Create a cinematic coffee product film.",
        studio: AUTO_STUDIO,
        references: [],
      }).success,
    ).toBe(true);
  });
  it("accepts a best-fit studio with a brief explanation", () => {
    expect(planSchema.parse(plan).bestFit).toEqual(plan.bestFit);
  });
  it("rejects studios outside the available catalog", () => {
    expect(
      planSchema.safeParse({ ...plan, bestFit: { ...plan.bestFit, studio: "Unknown Studio" } })
        .success,
    ).toBe(false);
  });
  it("requires a nonempty explanation for the recommendation", () => {
    expect(
      planSchema.safeParse({ ...plan, bestFit: { ...plan.bestFit, explanation: " " } }).success,
    ).toBe(false);
  });
});
