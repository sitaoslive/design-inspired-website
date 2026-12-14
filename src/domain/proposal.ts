import { serviceWorkflowSchema } from "./service-workflow";
import { z } from "zod";

export const serviceScopeSnapshotSchema = z
  .object({
    offerCode: z.string(),
    offerName: z.string(),
    description: z.string(),
    deliverables: z.array(z.string()),
    intakeRequirements: z.array(z.string()),
    priceCents: z.number().int().positive(),
    creditCents: z.number().int().nonnegative(),
    billing: z.enum(["one_time", "monthly"]),
    deliveryDays: z.number().int().positive().nullable(),
    revisionRounds: z.number().int().nonnegative(),
    workflow: serviceWorkflowSchema.optional(),
    catalogueRevision: z.number().int().positive().optional(),
    estimatedCostCents: z.number().int().nonnegative().nullable().optional(),
  })
  .refine((s) => s.creditCents < s.priceCents);
export type ServiceScopeSnapshot = z.infer<typeof serviceScopeSnapshotSchema>;
// Pure 6-slide proposal generator for Trinity AI Studio deals.

export interface ProposalSlide {
  slideNumber: number;
  title: string;
  subtitle: string;
  bullets: string[];
}

export function buildSixSlideProposal(input: {
  companyName: string;
  domain: string;
  visibleOpportunity: string | null;
  offerName: string;
  netPriceFormatted: string;
  deliveryDays: number | null;
  revisionRounds: number;
  checkoutUrl: string | null;
  description?: string;
  deliverables?: readonly string[];
  intakeRequirements?: readonly string[];
  billing?: "one_time" | "monthly";
}): ProposalSlide[] {
  return [
    {
      slideNumber: 1,
      title: `Spec Creative Concept for ${input.companyName}`,
      subtitle: "Prepared by Trinity AI Studio · Trinity AD",
      bullets: [
        `Target Brand: ${input.companyName} (${input.domain})`,
        `Recommended Package: ${input.offerName}`,
        input.description || "Proposed service; confirm the brief before production.",
      ],
    },
    {
      slideNumber: 2,
      title: "Visible Opportunity & Diagnosis",
      subtitle: "Business objective and proposed approach",
      bullets: [
        input.visibleOpportunity || "Business opportunity to be confirmed during discovery.",
        "Confirm the objective, intended audience and success criteria.",
      ],
    },
    {
      slideNumber: 3,
      title: "Creative Direction",
      subtitle: "Proposed approach, subject to review",
      bullets: [
        "Agree on the creative direction and brand references before production.",
        "Production and publication require approved deliverables.",
      ],
    },
    {
      slideNumber: 4,
      title: `Scope: ${input.offerName}`,
      subtitle: "Deliverables & Revision Guardrails",
      bullets: [
        input.deliveryDays
          ? `Turnaround: ${input.deliveryDays} business days from onboarding`
          : "Delivery schedule to be confirmed",
        `Included Revision Rounds: ${input.revisionRounds}`,
        ...(input.deliverables?.length
          ? input.deliverables
          : ["Specific deliverables to be agreed before purchase."]),
      ],
    },
    {
      slideNumber: 5,
      title: "Production Timeline",
      subtitle: "From kickoff to launch",
      bullets: [
        "Kickoff: Confirm onboarding brief and approved scope",
        ...(input.intakeRequirements?.length
          ? input.intakeRequirements.map((item) => `Required: ${item}`)
          : ["Confirm required materials during onboarding."]),
        "Production: Follow the agreed service scope",
        "Review: Private client portal approval & final delivery",
      ],
    },
    {
      slideNumber: 6,
      title: "Investment & Next Step",
      subtitle: `Investment: ${input.netPriceFormatted}${input.billing === "monthly" ? " / month" : ""}`,
      bullets: [
        input.checkoutUrl
          ? `Secure Checkout Link: ${input.checkoutUrl}`
          : "Reply to confirm and receive your direct Stripe Checkout link.",
        "Confirm payment and onboarding requirements before work begins.",
      ],
    },
  ];
}
