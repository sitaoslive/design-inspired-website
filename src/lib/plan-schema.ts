import { z } from "zod";
import { studioMatchCopy, studios } from "./site-content";

export const studioNames: readonly string[] = studios.map((s) => s.name);
export const AUTO_STUDIO = studioMatchCopy.automaticChoice;
const studioSchema = z
  .string()
  .refine((s) => studioNames.includes(s), "Choose an available studio");
export const MAX_FILES = 4;
export const MAX_FILE_BYTES = 4 * 1024 * 1024;
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];
export const TEXT_TYPES = ["text/plain", "text/markdown"];

export const referenceSchema = z.object({
  name: z.string().min(1).max(200),
  type: z.string(),
  // data URL for images, raw text for text files
  content: z.string().max(Math.ceil(MAX_FILE_BYTES * 1.4)),
});

export const planInputSchema = z.object({
  brand: z.string().trim().min(2, "Tell us your brand or project name").max(120),
  goals: z.string().trim().min(20, "Describe your goals in at least 20 characters").max(3000),
  studio: z.string().refine((s) => s === AUTO_STUDIO || studioNames.includes(s), "Choose a studio"),
  references: z
    .array(referenceSchema)
    .max(MAX_FILES, `Up to ${MAX_FILES} files`)
    .refine(
      (r) => r.every((f) => IMAGE_TYPES.includes(f.type) || TEXT_TYPES.includes(f.type)),
      "Only images or text files",
    ),
});
export type PlanInput = z.infer<typeof planInputSchema>;

export const planSchema = z.object({
  bestFit: z.object({ studio: studioSchema, explanation: z.string().trim().min(1) }),
  title: z.string(),
  summary: z.string(),
  concept: z.string(),
  recommendedStudios: z.array(z.object({ studio: z.string(), role: z.string() })),
  phases: z.array(z.object({ name: z.string(), deliverables: z.array(z.string()) })),
  referenceInsights: z.array(z.string()),
  nextStep: z.string(),
});
export type ProjectPlan = z.infer<typeof planSchema>;

export const planJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: [
    "bestFit",
    "title",
    "summary",
    "concept",
    "recommendedStudios",
    "phases",
    "referenceInsights",
    "nextStep",
  ],
  properties: {
    bestFit: {
      type: "object",
      additionalProperties: false,
      required: ["studio", "explanation"],
      properties: {
        studio: { type: "string", enum: studioNames },
        explanation: { type: "string" },
      },
    },
    title: { type: "string" },
    summary: { type: "string" },
    concept: { type: "string" },
    recommendedStudios: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["studio", "role"],
        properties: { studio: { type: "string" }, role: { type: "string" } },
      },
    },
    phases: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "deliverables"],
        properties: {
          name: { type: "string" },
          deliverables: { type: "array", items: { type: "string" } },
        },
      },
    },
    referenceInsights: { type: "array", items: { type: "string" } },
    nextStep: { type: "string" },
  },
} as const;
