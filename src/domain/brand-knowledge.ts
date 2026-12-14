import { z } from "zod";
export const knowledgeLayers = [
  "business",
  "brand",
  "audience",
  "product",
  "visual",
  "cinematic",
  "website",
  "marketing",
  "commercial",
  "competitive",
  "creative_memory",
  "performance",
] as const;
export const knowledgeLabels: Record<(typeof knowledgeLayers)[number], string> = {
  business: "Business & goals",
  brand: "Brand identity",
  audience: "Audience & needs",
  product: "Product & benefits",
  visual: "Visual direction",
  cinematic: "Cinematic identity",
  website: "Website & user journey",
  marketing: "Marketing & channels",
  commercial: "Commercial offers",
  competitive: "Competitive landscape",
  creative_memory: "Creative preferences & lessons",
  performance: "Measured performance",
};
export const knowledgeFactSchema = z
  .object({
    layer: z.enum(knowledgeLayers),
    text: z.string().trim().min(1).max(1500),
    source: z.string().trim().min(1).max(500),
    status: z.enum(["confirmed", "suggested"]),
  })
  .strict();
export const knowledgeFactsSchema = z
  .array(knowledgeFactSchema)
  .max(12)
  .refine((f) => new Set(f.map((x) => x.layer)).size === f.length, "Use one entry per layer");
export type KnowledgeFact = z.infer<typeof knowledgeFactSchema>;
function readText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
export function confirmedKnowledgeContext(facts: KnowledgeFact[]) {
  return facts
    .filter((f) => f.status === "confirmed")
    .map((f) => ({ layer: f.layer, text: f.text, source: f.source }))
    .map((f) => JSON.stringify(f))
    .join("\n")
    .slice(0, 16000);
}

/** Imports recorded observations as suggestions, never auto-confirmed facts. */
export function suggestBrandKnowledge(input: {
  profile: Record<string, unknown>;
  answers: Record<string, string>;
  references: readonly { fileName: string; palette: string[]; brightness: number }[];
  preferences: readonly { title: string; feedback: string }[];
}): KnowledgeFact[] {
  const result: KnowledgeFact[] = [];

  const add = (
    layer: KnowledgeFact["layer"],
    values: readonly [string, unknown][],
    source: string,
  ) => {
    const content = values
      .map(([label, v]) => [label, readText(v)] as const)
      .filter(([, v]) => !!v)
      .map(([label, v]) => label + ": " + v)
      .join("\n")
      .slice(0, 1500);
    if (content)
      result.push({ layer, text: content, source: source.slice(0, 500), status: "suggested" });
  };
  const p = input.profile,
    d = input.answers;
  add(
    "business",
    [
      ["Industry", p["industry"]],
      ["Objective", d["goal"]],
      ["Market", d["market"]],
    ],
    "Saved business discovery — confirm accuracy",
  );
  add(
    "brand",
    [
      ["Name", p["brand_name"]],
      ["Tone", p["tone"]],
      ["Restrictions", d["restrictions"]],
    ],
    "Saved brand profile and discovery",
  );
  add(
    "audience",
    [
      ["Audience", p["audience"]],
      ["Additional context", d["audience"]],
    ],
    "Saved audience answers",
  );
  add(
    "product",
    [
      ["Offer", d["offer"]],
      ["Product", d["product"]],
      ["Signature dish", d["signature_dish"]],
      ["Experience", d["experience"]],
      ["Property", d["property"]],
      ["Collection", d["collection"]],
    ],
    "Saved product and niche discovery",
  );
  add(
    "visual",
    [
      ["Brand colors", p["colors"]],
      ["Visual direction", p["visual_style"]],
      [
        "Selected reference observations",
        input.references
          .map(
            (r) =>
              r.fileName + ": " + r.palette.join(", ") + "; brightness " + r.brightness + "/255",
          )
          .join("\n"),
      ],
    ],
    "Saved visual profile and selected image observations — not verified identity",
  );
  add(
    "website",
    [
      ["Source notes", p["references_notes"]],
      ["Booking", d["booking"]],
      ["Purchase", d["purchase"]],
      ["Inquiry", d["inquiry"]],
      ["Conversion", d["conversion"]],
    ],
    "Customer-provided website and discovery notes",
  );
  add(
    "commercial",
    [
      ["Offer", d["offer"]],
      ["Target outcome", d["goal"]],
    ],
    "Saved commercial discovery",
  );
  add(
    "competitive",
    [["Differentiator", d["differentiator"]]],
    "Customer's stated differentiator — not independent competitor research",
  );
  add(
    "creative_memory",
    [
      [
        "Approved preferences",
        input.preferences.map((r) => r.title + ": " + r.feedback).join("\n"),
      ],
    ],
    "Customer-approved asset feedback",
  );
  return knowledgeFactsSchema.parse(result);
}
