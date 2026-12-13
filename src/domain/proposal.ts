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
}): ProposalSlide[] {
  return [
    {
      slideNumber: 1,
      title: `Spec Creative Concept for ${input.companyName}`,
      subtitle: "Prepared by Trinity AI Studio · Trinity AD",
      bullets: [
        `Target Brand: ${input.companyName} (${input.domain})`,
        `Recommended Package: ${input.offerName}`,
        "Built from your public brand materials and campaign positioning",
      ],
    },
    {
      slideNumber: 2,
      title: "Visible Opportunity & Diagnosis",
      subtitle: "Why this unlocks immediate conversion lift",
      bullets: [
        input.visibleOpportunity ||
          "Strong product foundation with room for higher-converting cinematic creative.",
        "Studio-grade motion & visual storytelling tailored to your audience.",
      ],
    },
    {
      slideNumber: 3,
      title: "Your Custom Spec Demo",
      subtitle: "Included in your review link",
      bullets: [
        "Tailored visual direction & pacing built specifically for your brand.",
        "Ready to launch across paid social, landing pages, and brand channels.",
      ],
    },
    {
      slideNumber: 4,
      title: `Scope: ${input.offerName}`,
      subtitle: "Deliverables & Revision Guardrails",
      bullets: [
        input.deliveryDays
          ? `Turnaround: ${input.deliveryDays} business days from onboarding`
          : "Monthly recurring creative cadence",
        `Included Revision Rounds: ${input.revisionRounds}`,
        "Full commercial ownership upon delivery",
      ],
    },
    {
      slideNumber: 5,
      title: "Production Timeline",
      subtitle: "From kickoff to launch",
      bullets: [
        "Day 1: Onboarding brief & asset intake",
        "Production: Concepting, AI studio rendering & human creative direction",
        "Review: Private client portal approval & final delivery",
      ],
    },
    {
      slideNumber: 6,
      title: "Investment & Next Step",
      subtitle: `Total Investment: ${input.netPriceFormatted}`,
      bullets: [
        input.checkoutUrl
          ? `Secure Checkout Link: ${input.checkoutUrl}`
          : "Reply to confirm and receive your direct Stripe Checkout link.",
        "Onboarding begins automatically upon payment confirmation.",
      ],
    },
  ];
}
