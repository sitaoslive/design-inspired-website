import { z } from "zod";

export const educationSections = [
  ["identity", "Business identity and goals"],
  ["audience", "Ideal customers and markets"],
  ["catalogue", "Products, artwork, prices and availability"],
  ["brand", "Brand style, story and approved references"],
  ["sales", "Sales terms, discounts and customer care"],
  ["shipping", "Fulfillment, shipping, insurance and returns"],
  ["marketing", "Social channels, advertising and content guidelines"],
  ["limits", "Budgets, permissions and escalation rules"],
] as const;

export const clientBriefSchema = z
  .object({
    identity: z.string().trim().max(1400),
    audience: z.string().trim().max(1400),
    catalogue: z.string().trim().max(1400),
    brand: z.string().trim().max(1400),
    sales: z.string().trim().max(1400),
    shipping: z.string().trim().max(1400),
    marketing: z.string().trim().max(1400),
    limits: z.string().trim().max(1400),
  })
  .strict()
  .refine(
    (brief) => educationSections.some(([key]) => brief[key].length >= 20),
    "Provide at least one substantive business fact.",
  );

export function compileClientBrief(raw: unknown) {
  const brief = clientBriefSchema.parse(raw);
  return educationSections
    .map(
      ([key, label]) =>
        label + ":\n" + (brief[key] || "Not provided — ask the business owner; do not assume."),
    )
    .join("\n\n");
}
