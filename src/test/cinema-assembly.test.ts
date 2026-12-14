import { describe, it, expect } from "vitest";
import { assemblySize, fitClip, validateAssemblyFiles } from "@/domain/cinema-assembly";
describe("Cinema export constraints", () => {
  it("supports all storyboard formats with letterboxing rather than distortion", () => {
    expect(assemblySize("9:16")).toEqual({ width: 720, height: 1280 });
    expect(fitClip(1920, 1080, 720, 1280)).toEqual({ x: 0, y: 437.5, width: 720, height: 405 });
    expect(() => assemblySize("bad")).toThrow();
  });
  it("enforces file types and total resource limits", () => {
    expect(() => validateAssemblyFiles([{ size: 500, type: "video/mp4" }])).not.toThrow();
    expect(() => validateAssemblyFiles([{ size: 0, type: "video/mp4" }])).toThrow();
    expect(() =>
      validateAssemblyFiles([{ size: 200 * 1024 * 1024, type: "video/webm" }]),
    ).toThrow();
    expect(() => validateAssemblyFiles([{ size: 500, type: "text/html" }])).toThrow();
  });
});
