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
  defaultEstimatedCostCents: number;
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
    defaultEstimatedCostCents: 0,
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
    defaultEstimatedCostCents: 5,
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
    defaultEstimatedCostCents: 150,
  },
  {
    toolId: "fal_image",
    provider: "fal_ai",
    description: "High-resolution product, brand, and start/end-frame image generation.",
    supportedOperations: ["text_to_image", "image_to_image", "upscale"],
    excludedResponsibilities: ["video_assembly", "crm_management"],
    requiresApproval: true,
    cacheEligible: true,
    dataSensitivity: "internal",
    maxRetries: 1,
    executionType: "async_job",
    defaultTier: 2,
    defaultEstimatedCostCents: 35,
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
    defaultEstimatedCostCents: 15,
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
    defaultEstimatedCostCents: 10,
  },
  {
    toolId: "ghl_crm",
    provider: "gohighlevel",
    description:
      "Prepare owner-reviewed prospect drafts, process verified replies, and apply opt-outs.",
    supportedOperations: ["prepare_review_drafts", "process_reply_webhook", "apply_opt_out"],
    excludedResponsibilities: ["unapproved_cold_send", "direct_send"],
    requiresApproval: true,
    cacheEligible: false,
    dataSensitivity: "confidential",
    maxRetries: 3,
    executionType: "sync",
    defaultTier: 0,
    defaultEstimatedCostCents: 0,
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
    defaultEstimatedCostCents: 0,
  },
  {
    toolId: "stripe_billing",
    provider: "stripe",
    description:
      "Reconcile saved checkout sessions, verify payment events, and inspect subscription state.",
    supportedOperations: ["reconcile_payments", "process_webhook", "inspect_subscription"],
    excludedResponsibilities: ["unauthorized_refunds"],
    requiresApproval: true,
    cacheEligible: false,
    dataSensitivity: "restricted",
    maxRetries: 2,
    executionType: "sync",
    defaultTier: 0,
    defaultEstimatedCostCents: 0,
  },
  {
    toolId: "n8n_workflows",
    provider: "n8n",
    description:
      "Allowlisted, idempotent background jobs with HMAC-signed dispatch and completion callbacks.",
    supportedOperations: ["dispatch_job", "receive_result"],
    excludedResponsibilities: ["direct_email_send", "deal_stage_mutation"],
    requiresApproval: false,
    cacheEligible: false,
    dataSensitivity: "internal",
    maxRetries: 3,
    executionType: "webhook",
    defaultTier: 0,
    defaultEstimatedCostCents: 0,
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
  const add = (
    capabilityId: string,
    assignedAgent: string,
    tier: IntelligenceTier,
    estimatedCostCents: number,
    description: string,
    requiresApproval?: boolean,
  ) => {
    const descriptor = getCapability(capabilityId);
    if (!descriptor) throw new Error("Unknown capability: " + capabilityId);
    steps.push({
      stepOrder: order++,
      capabilityId,
      assignedAgent,
      tier,
      requiresApproval: requiresApproval ?? descriptor.requiresApproval,
      estimatedCostCents,
      description,
    });
  };

  add(
    "deterministic_engine",
    "trinity_ceo",
    0,
    0,
    "Read Company Brain, customer context, active goals, permissions and live database state before external work.",
    false,
  );

  const wantsResearch = /research|prospect|competitor|market|discover businesses|lead list/.test(
    lower,
  );
  const wantsVideo = /video|commercial|reel|cinematic|film|motion/.test(lower);
  const wantsImage = /image|photo|photography|visual|campaign|advert|product shot/.test(lower);
  const wantsWebsite = /website|framer|landing page|web page|site redesign/.test(lower);
  const wantsOutreach = /email|outreach|follow.?up|reply|prospect sequence/.test(lower);
  const wantsBilling = /billing|payment|stripe|checkout|reconcil/.test(lower);
  const wantsAutomation = /automation|workflow|background job|n8n|orchestrat/.test(lower);

  if (wantsResearch) {
    add(
      "apify_research",
      "research_director",
      1,
      15,
      "Check live research cache, run permitted Apify discovery, ingest the finished dataset and preserve source evidence.",
      false,
    );
  }

  if (wantsVideo || wantsImage || wantsWebsite) {
    add(
      "neokens_inference",
      wantsVideo ? "video_director" : wantsWebsite ? "website_director" : "creative_director",
      3,
      8,
      "Build a brand-aware strategy, creative brief, production plan and verifiable acceptance criteria.",
      false,
    );
  }

  if (wantsImage) {
    add(
      "fal_image",
      "creative_director",
      2,
      35,
      "Generate approved brand-aware image assets; persist results in the private customer asset library.",
      true,
    );
  }

  if (wantsVideo) {
    add(
      "ltx_video",
      "video_director",
      3,
      150,
      "Render approved storyboard scenes, persist the completed video and retain provider cost evidence.",
      true,
    );
  }

  if (wantsWebsite) {
    add(
      "framer_web",
      "website_director",
      2,
      10,
      "Prepare a complete sitemap/content handoff and perform only the supported, approval-gated Framer CMS operation.",
      true,
    );
  }

  if (wantsOutreach) {
    add(
      "ghl_crm",
      "sales_director",
      0,
      0,
      "Prepare eligible, evidence-backed outreach drafts in the owner review queue. Sending remains a separate approved action.",
      true,
    );
  }

  if (wantsBilling) {
    add(
      "stripe_billing",
      "finance_director",
      0,
      0,
      "Reconcile saved Stripe checkouts and verified payment events. Do not create new charges or issue refunds.",
      true,
    );
  }

  if (wantsAutomation) {
    add(
      "n8n_workflows",
      "operations_director",
      0,
      0,
      "Dispatch an allowlisted, idempotent background job and wait for its signed completion callback.",
      false,
    );
  }

  if (steps.length === 1) {
    add(
      "neokens_inference",
      "trinity_ceo",
      2,
      5,
      "Synthesize an executive recommendation grounded in retrieved business evidence.",
      false,
    );
  }

  const totalEstimatedCostCents = steps.reduce((sum, step) => sum + step.estimatedCostCents, 0);
  return {
    steps,
    totalEstimatedCostCents,
    requiresApproval: steps.some((step) => step.requiresApproval),
  };
}
