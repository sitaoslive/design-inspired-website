import { describe, expect, it } from "vitest";
import { boundedImageCorrection, correctedMotionPrompt } from "@/domain/creative-correction";
const criterion = { score: 5, observation: "Looks consistent" };
const report = {
  composition: criterion,
  realism: criterion,
  subjectConsistency: criterion,
  lighting: criterion,
  typography: criterion,
  briefAlignment: criterion,
  criticalDefects: ["Broken geometry"],
  uncertainty: [],
  correction: "Restore correct geometry",
};
describe("Bounded creative correction", () => {
  it("allows a known defect within budget but not uncertainty or repeated attempts", () => {
    expect(boundedImageCorrection(report, 1)).toContain("Preserve the approved concept");
    expect(boundedImageCorrection(report, 0)).toBeNull();
    expect(
      boundedImageCorrection({ ...report, uncertainty: ["Identity not verifiable"] }, 1),
    ).toBeNull();
    expect(boundedImageCorrection({ ...report, criticalDefects: [] }, 1)).toBeNull();
  });
  it("keys motion to regenerated frames", () => {
    expect(correctedMotionPrompt("scene", undefined)).toBe("scene");
    expect(correctedMotionPrompt("scene", ["a", "b"])).not.toBe(
      correctedMotionPrompt("scene", ["a", "c"]),
    );
  });
});
