import { describe, expect, it } from "vitest";
import { typographyFrame, validateTextCues } from "@/domain/animated-typography";
const cues = [
  { startMs: 0, endMs: 3000, text: "Exact approved hook" },
  { startMs: 3000, endMs: 6000, text: "Exact CTA" },
];
describe("Animated typography", () => {
  it("preserves copy and selects exact timeline cues", () => {
    validateTextCues(cues, 6000);
    expect(typographyFrame(cues, 400, "rise")).toMatchObject({
      text: "Exact approved hook",
      opacity: 1,
      offset: 0,
    });
    expect(typographyFrame(cues, 3100, "reveal")?.reveal).toBeLessThan(1);
    expect(typographyFrame(cues, 6000, "static")).toBeNull();
    expect(() => validateTextCues(cues, 7000)).toThrow();
  });
});
