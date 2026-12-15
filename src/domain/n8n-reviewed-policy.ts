import { z } from "zod";

export const n8nPolicyKind = z.enum([
  "research.run",
  "prospect.score",
  "demo.generate",
  "message.draft",
  "payments.reconcile",
]);
export const n8nPolicyInput = z.object({
  kind: n8nPolicyKind,
  revision: z.number().int().nonnegative(),
  enabled: z.boolean(),
  maxCostCents: z.number().int().min(1).max(1000000),
  evidence: z.string().trim().min(10).max(1000),
  reviewed: z.literal(true),
});
export type N8nPolicyInput = z.infer<typeof n8nPolicyInput>;
export const n8nPolicyRecord = z.object({
  kind: n8nPolicyKind,
  revision: z.number().int().positive(),
  enabled: z.boolean(),
  max_cost_cents: z.number().int().positive(),
  reviewed_at: z.string(),
  review_evidence: z.string().nullable(),
});
