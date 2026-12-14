import { describe, expect, it } from "vitest";
import { executivePriority, TRINITY_EXECUTIVE_POLICY } from "@/domain/trinity-executive";

describe("TRINITY executive intelligence", () => {
  it("prioritizes high-risk issues above revenue opportunities", () => {
    expect(executivePriority({ category: "risk", riskLevel: "high" })).toBeLessThan(
      executivePriority({ category: "revenue", riskLevel: "medium" }),
    );
  });

  it("distinguishes recommendation from permission to execute", () => {
    expect(TRINITY_EXECUTIVE_POLICY).toContain("not authorization");
    expect(TRINITY_EXECUTIVE_POLICY).toContain("without evidence");
  });
});
