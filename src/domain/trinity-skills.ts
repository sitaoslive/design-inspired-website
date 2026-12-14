import { z } from "zod";
import { getCapability, type PlannedTaskStep } from "./capability-registry";

// Versioned, server-owned procedures. The model may choose a skill, never its authority.
export const TRINITY_SKILLS = [
  {
    id: "business_review",
    title: "Review my business",
    agent: "trinity_ceo",
    capabilities: ["deterministic_engine", "neokens_inference"],
    goal: "Evidence-based priorities and measurable actions",
  },
  {
    id: "growth_strategy",
    title: "Grow sales",
    agent: "sales_director",
    capabilities: ["deterministic_engine", "neokens_inference"],
    goal: "Qualified pipeline, offers, channel economics and next actions",
  },
  {
    id: "campaign",
    title: "Plan a campaign",
    agent: "marketing_director",
    capabilities: ["deterministic_engine", "neokens_inference"],
    goal: "Campaign brief, content calendar, hooks and success metrics",
  },
  {
    id: "image_production",
    title: "Create imagery",
    agent: "image_director",
    capabilities: ["deterministic_engine", "neokens_inference", "fal_image"],
    goal: "Brand-consistent image concept and approved render",
  },
  {
    id: "cinema_production",
    title: "Create cinematic video",
    agent: "video_director",
    capabilities: ["deterministic_engine", "neokens_inference", "ltx_video"],
    goal: "Story concept and approved video request",
  },
  {
    id: "website_blueprint",
    title: "Design a website",
    agent: "website_director",
    capabilities: ["deterministic_engine", "neokens_inference"],
    goal: "Conversion strategy, information architecture and copy blueprint",
  },
  {
    id: "customer_success",
    title: "Improve customer experience",
    agent: "customer_success_director",
    capabilities: ["deterministic_engine", "neokens_inference"],
    goal: "Retention and delivery priorities, human-reviewed drafts",
  },
  {
    id: "financial_review",
    title: "Review profitability",
    agent: "finance_director",
    capabilities: ["deterministic_engine", "neokens_inference"],
    goal: "Recorded revenue, costs, risks and missing evidence",
  },
  {
    id: "market_research",
    title: "Research a market",
    agent: "research_director",
    capabilities: ["deterministic_engine", "apify_research", "neokens_inference"],
    goal: "Retrieve approved public research, review evidence and synthesize findings without creating unverified leads",
  },
  {
    id: "commercial_draft_queue",
    title: "Prepare sales outreach drafts",
    agent: "sales_director",
    capabilities: ["deterministic_engine", "ghl_crm"],
    goal: "Prepare at most five reviewable drafts for existing qualified prospects with ready demos; never send",
  },
  {
    id: "digital_product",
    title: "Design a low-ticket product",
    agent: "product_director",
    capabilities: ["deterministic_engine", "neokens_inference"],
    goal: "Personalized deliverable prototype, demand validation, economics and release checks",
  },
] as const;

const proposalSchema = z.object({
  skillId: z.string().max(80),
  summary: z.string().trim().min(1).max(1600),
  steps: z
    .array(
      z.object({
        capabilityId: z.string().max(80),
        description: z.string().trim().min(1).max(500),
      }),
    )
    .min(1)
    .max(5),
});

const COST_CENTS: Readonly<Record<string, number>> = {
  deterministic_engine: 0,
  neokens_inference: 8,
  fal_image: 35,
  ltx_video: 150,
  apify_research: 15,
  ghl_crm: 0,
};

export function validateSkillPlan(raw: string) {
  let decoded: unknown;
  try {
    decoded = JSON.parse(raw.trim());
  } catch {
    return null;
  }
  const parsed = proposalSchema.safeParse(decoded);
  if (!parsed.success) return null;
  const skill = TRINITY_SKILLS.find((s) => s.id === parsed.data.skillId);
  if (!skill) return null;
  const allowed = new Set<string>(skill.capabilities);
  const seen = new Set<string>();
  const steps: PlannedTaskStep[] = [];
  const append = (id: string, description: string) => {
    const capability = getCapability(id);
    const cost = COST_CENTS[id];
    if (!capability || cost === undefined || !allowed.has(id) || seen.has(id)) return false;
    steps.push({
      stepOrder: steps.length + 1,
      capabilityId: id,
      assignedAgent: id === "deterministic_engine" ? "trinity_ceo" : skill.agent,
      tier: capability.defaultTier,
      requiresApproval: id !== "deterministic_engine",
      estimatedCostCents: cost,
      description,
    });
    seen.add(id);
    return true;
  };
  append("deterministic_engine", "Review the live recorded business snapshot and goals.");
  for (const step of parsed.data.steps) {
    if (step.capabilityId === "deterministic_engine") continue;
    if (!append(step.capabilityId, step.description)) return null;
  }
  if (steps.length < 2) return null;
  const research = steps.findIndex((step) => step.capabilityId === "apify_research");
  const synthesis = steps.findIndex((step) => step.capabilityId === "neokens_inference");
  if (research >= 0 && synthesis >= 0 && synthesis < research) return null;
  return {
    skillId: skill.id,
    summary: parsed.data.summary,
    steps,
    totalEstimatedCostCents: steps.reduce((sum, step) => sum + step.estimatedCostCents, 0),
    requiresApproval: true,
  };
}
