import { describe, expect, it } from "vitest";
import { formatPrice } from "@/lib/plans";

describe("formatPrice", () => {
  it("shows whole-dollar monthly prices", () => {
    expect(formatPrice(4900)).toBe("$49");
    expect(formatPrice(19900)).toBe("$199");
  });
  it("shows Custom when a plan has no price", () => {
    expect(formatPrice(null)).toBe("Custom");
  });
});
