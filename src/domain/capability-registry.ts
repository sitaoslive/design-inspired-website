import { requestedSocialFormats } from "./social-production";
// Universal Capability Registry & Policy/Tier Planner for Trinity NEXUS (Pure, zero I/O).

export type IntelligenceTier = 0 | 1 | 2 | 3 | 4;

export interface CapabilityDescriptor {
  toolId: string;
  provider: string;
  description: string;
  supportedOperations: readonly string[];
  excludedResponsibilities: readonly string[];
  requiresApproval: boolean;
  cacheEligible: boolean;
  dataSensitivity: "public" | "internal" | "confidential" | "restricted";
  maxRetries: number;
  executionType: "sync" | "async_job" | "webhook";
  defaultTier: IntelligenceTier;
}

export const UNIVERSAL_CAPABILITY_REGISTRY: readonly CapabilityDescriptor[] = [
  {
    toolId: "deterministic_engine",
    provider: "trinity_core",
    description:
      "Deterministic calculations, sorting, filtering, deduplication, validation, and rule evaluation.",
    supportedOperations: [
      "calculate_pricing",
      "validate_schema",
      "deduplicate",
      "check_state_transition",
    ],
    excludedResponsibilities: ["open_ended_generation"],
    requiresApproval: false,
    cacheEligible: false,
    dataSensitivity: "internal",
    maxRetries: 0,
    executionType: "sync",
    defaultTier: 0,
  },
  {
    toolId: "neokens_inference",
    provider: "neokens",
    description: "Language-model inference and structured text generation via Neokens V2.",
    supportedOperations: [
      "chat_completion",
      "anthropic_messages",
      "list_models",
      "structured_json",
    ],
    excludedResponsibilities: ["arbitrary_external_actions", "direct_email_send"],
    requiresApproval: false,
    cacheEligible: true,
    dataSensitivity: "confidential",
    maxRetries: 2,
    executionType: "sync",
    defaultTier: 2,
  },
  {
    toolId: "ltx_video",
    provider: "ltx_studio",
    description: "Video production and storyboard scene rendering via LTX API.",
    supportedOperations: ["generate_scene_video", "check_job_status"],
    excludedResponsibilities: ["business_reasoning", "crm_management", "external_research"],
    requiresApproval: true,
    cacheEligible: true,
    dataSensitivity: "internal",
    maxRetries: 1,
    executionType: "async_job",
    defaultTier: 3,
  },
  {
    toolId: "fal_image",
    provider: "fal_ai",
    description: "High-resolution product, brand, and start/end-frame image generation.",
    supportedOperations: ["text_to_image", "image_to_image", "upscale"],
    excludedResponsibilities: ["video_assembly", "crm_management"],
    requiresApproval: false,
    cacheEligible: true,
    dataSensitivity: "internal",
    maxRetries: 1,
    executionType: "async_job",
    defaultTier: 2,
  },
  {
    toolId: "apify_research",
    provider: "apify",
    description: "Permitted external business research and public data extraction.",
    supportedOperations: ["run_actor", "fetch_dataset"],
    excludedResponsibilities: ["creative_direction", "commercial_decisions"],
    requiresApproval: false,
    cacheEligible: true,
    dataSensitivity: "public",
    maxRetries: 1,
    executionType: "async_job",
    defaultTier: 1,
  },
  {
    toolId: "framer_web",
    provider: "framer",
    description: "Supported website CMS sync and publishing handoffs.",
    supportedOperations: ["sync_cms_webhook", "generate_sitemap_spec"],
    excludedResponsibilities: ["business_strategy", "unrestricted_editor_control"],
    requiresApproval: true,
    cacheEligible: true,
    dataSensitivity: "internal",
    maxRetries: 1,
    executionType: "webhook",
    defaultTier: 2,
  },
  {
    toolId: "ghl_crm",
    provider: "gohighlevel",
    description: "Approved prospect email outreach, reply detection, and opt-out handling.",
    supportedOperations: ["send_approved_email", "process_reply_webhook", "apply_opt_out"],
    excludedResponsibilities: ["unapproved_cold_send"],
    requiresApproval: true,
    cacheEligible: false,
    dataSensitivity: "confidential",
    maxRetries: 3,
    executionType: "sync",
    defaultTier: 0,
  },
  {
    toolId: "gmail_inbox",
    provider: "gmail",
    description: "Owner personal business inbox retrieval and reply drafting.",
    supportedOperations: ["list_threads", "summarise_thread", "draft_reply"],
    excludedResponsibilities: ["prospect_outreach_send", "credential_disclosure"],
    requiresApproval: true,
    cacheEligible: false,
    dataSensitivity: "restricted",
    maxRetries: 1,
    executionType: "sync",
    defaultTier: 2,
  },
  {
    toolId: "stripe_billing",
    provider: "stripe",
    description: "Checkout sessions, subscriptions, payments, and 48h reconciliation.",
    supportedOperations: ["create_checkout", "reconcile_payments", "process_webhook"],
    excludedResponsibilities: ["unauthorized_refunds"],
    requiresApproval: true,
    cacheEligible: false,
    dataSensitivity: "restricted",
    maxRetries: 2,
    executionType: "sync",
    defaultTier: 0,
  },
  {
    toolId: "n8n_workflows",
    provider: "n8n",
    description: "Event-driven background workflow orchestration with HMAC-signed webhooks.",
    supportedOperations: ["dispatch_job", "receive_result"],
    excludedResponsibilities: ["direct_email_send", "deal_stage_mutation"],
    requiresApproval: false,
    cacheEligible: false,
    dataSensitivity: "internal",
    maxRetries: 3,
    executionType: "webhook",
    defaultTier: 0,
  },
];

export function getCapability(toolId: string): CapabilityDescriptor | undefined {
  return UNIVERSAL_CAPABILITY_REGISTRY.find((c) => c.toolId === toolId);
}

export interface PlannedTaskStep {
  stepOrder: number;
  capabilityId: string;
  assignedAgent: string;
  tier: IntelligenceTier;
  requiresApproval: boolean;
  estimatedCostCents: number;
  description: string;
}

export function buildNexusTaskPlan(objective: string): {
  steps: PlannedTaskStep[];
  totalEstimatedCostCents: number;
  requiresApproval: boolean;
} {
  const lower = objective.toLowerCase();
  const steps: PlannedTaskStep[] = [];
  let order = 1;

  // Step 1: Always check internal memory / deterministic metrics first (Tier 0)
  steps.push({
    stepOrder: order++,
    capabilityId: "deterministic_engine",
    assignedAgent: "trinity_ceo",
    tier: 0,
    requiresApproval: false,
    estimatedCostCents: 0,
    description:
      "Query Company Brain, active goals, and live database state before external calls.",
  });

  if (lower.includes("research") || lower.includes("prospect") || lower.includes("competitor")) {
    steps.push({
      stepOrder: order++,
      capabilityId: "apify_research",
      assignedAgent: "research_director",
      tier: 1,
      requiresApproval: false,
      estimatedCostCents: 15,
      description:
        "Check research cache and run incremental Apify discovery only for missing records.",
    });
  }

  if (
    requestedSocialFormats(objective).length > 0 ||
    /\b(?:social content|social media campaign|content calendar)\b/i.test(objective)
  ) {
    steps.push({
      stepOrder: order++,
      capabilityId: "neokens_inference",
      assignedAgent: "social_director",
      tier: 3,
      requiresApproval: false,
      estimatedCostCents: 25,
      description:
        "Develop and validate a platform-native social production package; no render or publication.",
    });
  } else if (lower.includes("video") || lower.includes("commercial") || lower.includes("reel")) {
    steps.push({
      stepOrder: order++,
      capabilityId: "neokens_inference",
      assignedAgent: "video_director",
      tier: 3,
      requiresApproval: false,
      estimatedCostCents: 8,
      description: "Draft commercial concept, storyboard, and continuity bible.",
    });
    steps.push({
      stepOrder: order++,
      capabilityId: "ltx_video",
      assignedAgent: "video_director",
      tier: 3,
      requiresApproval: true,
      estimatedCostCents: 150,
      description: "Render approved storyboard scenes via LTX API.",
    });
  } else if (lower.includes("website") || lower.includes("framer") || lower.includes("landing")) {
    steps.push({
      stepOrder: order++,
      capabilityId: "framer_web",
      assignedAgent: "website_director",
      tier: 2,
      requiresApproval: true,
      estimatedCostCents: 10,
      description:
        "Generate sitemap/copy spec and execute supported Framer CMS sync (approval gated).",
    });
  } else if (lower.includes("email") || lower.includes("outreach") || lower.includes("follow")) {
    steps.push({
      stepOrder: order++,
      capabilityId: "ghl_crm",
      assignedAgent: "sales_director",
      tier: 0,
      requiresApproval: true,
      estimatedCostCents: 0,
      description: "Queue approved outreach through GoHighLevel guardrails.",
    });
  } else {
    steps.push({
      stepOrder: order++,
      capabilityId: "neokens_inference",
      assignedAgent: "trinity_ceo",
      tier: 2,
      requiresApproval: false,
      estimatedCostCents: 5,
      description: "Synthesize executive recommendation via Neokens V2 / Trinity Intelligence.",
    });
  }

  const totalEstimatedCostCents = steps.reduce((sum, s) => sum + s.estimatedCostCents, 0);
  const requiresApproval = steps.some((s) => s.requiresApproval);
  return { steps, totalEstimatedCostCents, requiresApproval };
}
