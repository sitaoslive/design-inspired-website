import { describe, expect, it } from "vitest";
import { validateSkillPlan } from "@/domain/trinity-skills";

const proposal = (skillId: string, capabilityId: string) =>
  JSON.stringify({
    skillId,
    summary: "A proposal",
    steps: [{ capabilityId, description: "Prepare the requested deliverable" }],
  });

describe("TRINITY skill policy", () => {
  it("derives cost, identity, order and approvals from server policy", () => {
    const result = validateSkillPlan(proposal("image_production", "fal_image"));
    expect(result?.steps.map((step) => step.capabilityId)).toEqual([
      "deterministic_engine",
      "fal_image",
    ]);
    expect(result?.steps[1]?.requiresApproval).toBe(true);
    expect(result?.steps[1]?.assignedAgent).toBe("image_director");
    expect(result?.totalEstimatedCostCents).toBe(35);
  });
  it("connects research and reviewed sales preparation with approval", () => {
    const research = validateSkillPlan(proposal("market_research", "apify_research"));
    expect(research?.steps[1]?.requiresApproval).toBe(true);
    expect(research?.steps[1]?.assignedAgent).toBe("research_director");
    const draft = validateSkillPlan(proposal("commercial_draft_queue", "ghl_crm"));
    expect(draft?.steps[1]?.requiresApproval).toBe(true);
    expect(draft?.steps[1]?.estimatedCostCents).toBe(0);
  });
  it("rejects research synthesis before research evidence", () => {
    expect(
      validateSkillPlan(
        JSON.stringify({
          skillId: "market_research",
          summary: "Research proposal",
          steps: [
            { capabilityId: "neokens_inference", description: "Summarize" },
            { capabilityId: "apify_research", description: "Research" },
          ],
        }),
      ),
    ).toBeNull();
  });
  it("rejects unknown skills, unimplemented operations and cross-skill capabilities", () => {
    expect(validateSkillPlan(proposal("admin", "fal_image"))).toBeNull();
    expect(validateSkillPlan(proposal("growth_strategy", "ghl_crm"))).toBeNull();
    expect(validateSkillPlan(proposal("financial_review", "ltx_video"))).toBeNull();
    expect(validateSkillPlan("invalid output")).toBeNull();
  });
});
