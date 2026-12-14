import { knowledgeFactsSchema, type KnowledgeFact } from "./brand-knowledge";

export const TRINITY_BRAND_PRESET: KnowledgeFact[] = knowledgeFactsSchema.parse([
  {
    layer: "business",
    text: "Trinity Ad creates premium advertising, cinematic campaigns, brand reinvention and websites. Trinity AI builds intelligent business systems and agents. Focus on profitable customer outcomes and repeatable delivery.",
    source: "Founder-editable Trinity starting point",
    status: "suggested",
  },
  {
    layer: "brand",
    text: "Trinity Ad. Ordinary products into icons. Bold, intelligent, editorial, human and direct. English and Spanish as appropriate. No generic AI language or invented claims.",
    source: "Founder-editable Trinity starting point",
    status: "suggested",
  },
  {
    layer: "visual",
    text: "Black #000000, graphite #161616, orange #FF6A00, white #FCFCFC, smoke #B3B3B3. Headlines Archivo ExtraBold 800; body Inter. Orange arrow, deliberate negative space, high contrast and restrained visual signatures.",
    source: "Founder-editable Trinity starting point",
    status: "suggested",
  },
  {
    layer: "cinematic",
    text: "Premium commercial photography, realistic movement, controlled lighting, strong product identity, purposeful macro details, shared keyframe continuity. Exact typography added in post-production, never hallucinated by image models.",
    source: "Founder-editable Trinity starting point",
    status: "suggested",
  },
  {
    layer: "audience",
    text: "Founders, emerging product brands, e-commerce and premium local businesses. Focus on desired outcomes, distinctive brands and commercially useful work.",
    source: "Founder-editable Trinity starting point",
    status: "suggested",
  },
  {
    layer: "commercial",
    text: "Use active verified offers, scope and approved prices only. Recommend the best fit; do not promise revenue or invent discounts. Escalate custom premium work.",
    source: "Founder-editable Trinity starting point",
    status: "suggested",
  },
]);
