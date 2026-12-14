import { z } from "zod";
export const serviceRoles = ["strategy", "creative", "production", "quality", "delivery"] as const;
export const serviceWorkflowStepSchema = z
  .object({
    title: z.string().trim().min(1).max(160),
    role: z.enum(serviceRoles),
    minutes: z.number().int().min(1).max(10080),
    instructions: z.string().trim().min(1).max(1000),
    deliverable: z.string().trim().min(1).max(300).nullable(),
  })
  .strict();
export const serviceWorkflowSchema = z.array(serviceWorkflowStepSchema).max(20);
export type ServiceWorkflowStep = z.infer<typeof serviceWorkflowStepSchema>;
export const suggestedServiceWorkflow: ServiceWorkflowStep[] = [
  {
    title: "Confirm strategy",
    role: "strategy",
    minutes: 30,
    instructions: "Review the accepted brief, audience and success criteria.",
    deliverable: null,
  },
  {
    title: "Approve creative direction",
    role: "creative",
    minutes: 60,
    instructions: "Review proposed creative direction against the agreed scope.",
    deliverable: null,
  },
  {
    title: "Produce agreed assets",
    role: "production",
    minutes: 120,
    instructions: "Create the assets and save private project drafts.",
    deliverable: null,
  },
  {
    title: "Quality review",
    role: "quality",
    minutes: 30,
    instructions: "Inspect every latest file against the brief and delivery requirements.",
    deliverable: null,
  },
];
