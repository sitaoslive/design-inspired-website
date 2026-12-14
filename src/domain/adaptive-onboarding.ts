import { matchIndustryTemplate } from "./industry-templates";

export type DiscoveryAnswers = Readonly<Record<string, string>>;
export interface DiscoveryQuestion {
  id: string;
  label: string;
  required: boolean;
}
const common: DiscoveryQuestion[] = [
  { id: "business_name", label: "What is your business name?", required: true },
  { id: "offer", label: "What product or service do you want to promote?", required: true },
  { id: "audience", label: "Who is your ideal customer?", required: true },
  { id: "goal", label: "What business result do you want to achieve?", required: true },
  { id: "differentiator", label: "Why should customers choose you?", required: true },
  { id: "tone", label: "How should your brand sound and feel?", required: false },
  { id: "market", label: "Which locations and languages do you serve?", required: false },
  { id: "restrictions", label: "What claims, imagery or styles must we avoid?", required: false },
];
const niche: Record<string, DiscoveryQuestion[]> = {
  restaurants: [
    {
      id: "signature_dish",
      label: "Which signature dishes or dining experiences should we feature?",
      required: true,
    },
    { id: "booking", label: "How should guests reserve or order?", required: true },
  ],
  hotels: [
    {
      id: "experience",
      label: "Which rooms, amenities and guest experiences distinguish your property?",
      required: true,
    },
    { id: "booking", label: "Where should guests book directly?", required: true },
  ],
  real_estate: [
    {
      id: "property",
      label: "Which property types, locations and verified features should we showcase?",
      required: true,
    },
    { id: "inquiry", label: "How should prospective buyers arrange a viewing?", required: true },
  ],
  fashion: [
    {
      id: "collection",
      label: "Which collection, materials and products should we feature?",
      required: true,
    },
    {
      id: "visual_direction",
      label: "Which editorial references represent your aesthetic?",
      required: false,
    },
  ],
  ecommerce: [
    {
      id: "product",
      label: "Which products, benefits and verified specifications matter most?",
      required: true,
    },
    { id: "purchase", label: "Where can customers purchase?", required: true },
  ],
  general: [
    {
      id: "conversion",
      label: "What action should interested customers take next?",
      required: true,
    },
  ],
};
export function buildDiscovery(industry: string, answers: DiscoveryAnswers) {
  const matched = matchIndustryTemplate(industry);
  const industryId =
    matched.id === "ecommerce" && !/e.?commerce|retail|shop|store|product/i.test(industry)
      ? "general"
      : matched.id;
  const questions = [...common, ...(niche[industryId] ?? niche["general"] ?? [])];
  const missing = questions.filter((q) => q.required && !answers[q.id]?.trim());
  const confirmed = Object.fromEntries(
    questions
      .filter((q) => answers[q.id]?.trim())
      .map((q) => [q.id, (answers[q.id] ?? "").trim().slice(0, 2000)]),
  );
  return {
    industryId,
    questions,
    nextQuestion: missing[0] ?? questions.find((q) => !answers[q.id]?.trim()) ?? null,
    ready: missing.length === 0,
    confirmed,
    completionPct: Math.round(
      (100 *
        (questions.length -
          missing.length -
          questions.filter((q) => !q.required && !answers[q.id]?.trim()).length)) /
        questions.length,
    ),
  };
}
export function buildDiscoveryContext(industry: string, answers: DiscoveryAnswers): string {
  const discovery = buildDiscovery(industry, answers);
  return JSON.stringify({
    schemaVersion: 1,
    industry: discovery.industryId,
    customerProvided: discovery.confirmed,
    missingRequired: discovery.questions
      .filter((q) => q.required && !discovery.confirmed[q.id])
      .map((q) => q.id),
  });
}
