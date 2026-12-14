import { describe, it, expect } from "vitest";
import { sampleVisualProfile } from "@/domain/visual-reference";
import { buildCinemaDraft } from "@/domain/cinema-plan";
describe("Cinema planning and reference observations", () => {
  it("extracts observed pixel colors without inventing transparent pixels", () => {
    const p = sampleVisualProfile(
      new Uint8ClampedArray([255, 0, 0, 255, 255, 0, 0, 255, 0, 0, 255, 255, 0, 255, 0, 0]),
      2,
      2,
    );
    expect(p.palette).toEqual(["#ff0000", "#0000ff"]);
    expect(p.width).toBe(2);
  });
  it("creates distinct editable scene beats without fake frame identifiers", () => {
    const scenes = buildCinemaDraft("Launch a new product", "Warm light");
    expect(scenes).toHaveLength(4);
    expect(new Set(scenes.map((s) => s.prompt)).size).toBe(4);
    expect(scenes.every((s) => s.status === "planned" && !s.startFrameRef && !s.endFrameRef)).toBe(
      true,
    );
  });
});
