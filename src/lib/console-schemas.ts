import { z } from "zod";

export const httpsUrlSchema = z
  .string()
  .trim()
  .url("Must be a valid URL")
  .refine((val) => val.startsWith("https://"), {
    message: "URL must use https://",
  });

export const prospectSegmentSchema = z.enum([
  "ecommerce",
  "local_premium",
  "launch_startup",
  "agency",
  "saas",
]);

export const prospectSourceSchema = z.enum([
  "google_places",
  "meta_ad_library",
  "kickstarter",
  "indiegogo",
  "product_hunt",
  "manual",
]);

export const contactChannelKindSchema = z.enum([
  "email",
  "contact_form",
  "linkedin_company",
  "instagram_business",
]);

export const lostReasonSchema = z.enum([
  "no_reply",
  "not_interested",
  "timing",
  "budget",
  "competitor",
  "other",
]);

export const manualProspectInputSchema = z
  .object({
    company_name: z.string().trim().min(1).max(200),
    website: httpsUrlSchema.optional().or(z.literal("")),
    domain: z
      .string()
      .trim()
      .min(3)
      .max(255)
      .transform((v) => v.toLowerCase()),
    segment: prospectSegmentSchema,
    source_url: httpsUrlSchema,
    country: z.string().trim().max(100).optional(),
    city: z.string().trim().max(100).optional(),
    visible_opportunity: z.string().trim().max(1000).optional(),
    proposed_offer: z.string().trim().max(100).optional(),
    decision_maker_name: z.string().trim().max(150).optional(),
    decision_maker_source_url: httpsUrlSchema.optional().or(z.literal("")),
    channel_kind: contactChannelKindSchema,
    channel_value: z.string().trim().min(1).max(320),
    channel_source_url: httpsUrlSchema,
  })
  .strict()
  .refine(
    (data) =>
      !data.decision_maker_name ||
      Boolean(data.decision_maker_source_url && data.decision_maker_source_url.length > 0),
    {
      message: "Decision maker name requires a published source URL",
      path: ["decision_maker_source_url"],
    },
  );

export const messageEditSchema = z
  .object({
    messageId: z.string().uuid(),
    subject: z.string().trim().min(1).max(200),
    body: z.string().trim().min(1).max(10000),
  })
  .strict();

export const proposalCreateSchema = z
  .object({
    prospectId: z.string().uuid(),
    offerCode: z.string().trim().min(1).max(100),
    applyWowCredit: z.boolean().default(false),
  })
  .strict();

export const n8nWebhookSchema = z
  .object({
    event_id: z.string().trim().min(1).max(200),
    job_id: z.string().uuid(),
    status: z.enum(["succeeded", "failed"]),
    attempt: z.number().int().min(1).max(5),
    output: z.record(z.string(), z.unknown()).optional(),
    error: z.string().max(2000).optional(),
  })
  .strict();

export const ghlWebhookSchema = z
  .object({
    event_id: z.string().trim().min(1).max(200),
    type: z.enum(["inbound_reply", "opt_out", "dnd", "bounce", "complaint"]),
    email: z
      .string()
      .trim()
      .email()
      .transform((v) => v.toLowerCase()),
    domain: z.string().trim().optional(),
    ghl_message_id: z.string().trim().optional(),
    occurred_at: z.string().optional(),
  })
  .strict();

export const revisionRequestInputSchema = z
  .object({
    token: z.string().trim().min(16).max(256),
    deliverableId: z.string().uuid().optional(),
    notes: z.string().trim().min(1).max(5000),
  })
  .strict();

export const brainEntryInputSchema = z
  .object({
    category: z.enum([
      "brand_dna",
      "playbook",
      "offer_insight",
      "objection",
      "win_loss",
      "agent_note",
    ]),
    title: z.string().trim().min(1).max(200),
    content: z.string().trim().min(1).max(20000),
    tags: z.array(z.string().trim().min(1).max(50)).max(20).default([]),
  })
  .strict();

export const goalCreateInputSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    metric: z.string().trim().min(1).max(100),
    targetValue: z.number().positive(),
    currentValue: z.number().min(0).default(0),
    deadline: z.string().optional(),
    ownerAgent: z.enum(["trinity_ceo", "researcher", "demo_director", "closer", "delivery_lead"]),
  })
  .strict();
