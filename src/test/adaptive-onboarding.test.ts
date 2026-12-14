import { describe, it, expect } from "vitest";
import { buildDiscovery, buildDiscoveryContext } from "@/domain/adaptive-onboarding";
describe("Adaptive discovery", () => {
  it("asks restaurant-specific questions", () =>
    expect(buildDiscovery("restaurant", {}).questions.some((q) => q.id === "signature_dish")).toBe(
      true,
    ));
  it("does not assume unknown businesses are retail", () =>
    expect(buildDiscovery("accounting consultancy", {}).industryId).toBe("general"));
  it("does not invent missing facts", () => {
    const result = JSON.parse(buildDiscoveryContext("hotel", { business_name: "Example" }));
    expect(result.customerProvided).toEqual({ business_name: "Example" });
    expect(result.missingRequired).toContain("experience");
  });
  it("skips answered questions", () =>
    expect(buildDiscovery("hotel", { business_name: "Example" }).nextQuestion?.id).toBe("offer"));
});
