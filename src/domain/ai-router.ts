// Pure Trinity Intelligence Router: task classification, PII redaction, capability matching,
// routing modes (economy | balanced | premium | manual), cost estimation, and fallback selection.

export type TaskCategory =
  | "simple_conversation"
  | "classification"
  | "data_extraction"
  | "summarisation"
  | "research"
  | "strategic_reasoning"
  | "coding"
  | "creative_direction"
  | "scriptwriting"
  | "campaign_planning"
  | "business_analysis"
  | "quality_evaluation"
  | "structured_data";

export type RoutingMode = "economy" | "balanced" | "premium" | "manual";
export type CustomerQualityMode = "FAST" | "PRO" | "CINEMA";

export interface RegistryModel {
  provider: string;
  modelId: string;
  displayName: string;
  modelFamily: string;
  supportsTools: boolean;
  supportsStreaming: boolean;
  supportsImage: boolean;
  supportsAudio: boolean;
  supportsStructuredOutput: boolean;
  available: boolean;
  enabled: boolean;
  designation: "preferred" | "backup" | "economy" | "premium" | "restricted" | "none";
  inputPricePer1mCents: number | null;
  outputPricePer1mCents: number | null;
  qualityScore?: number | null;
}

export interface TaskRequirements {
  category: TaskCategory;
  requiresPremiumQuality: boolean;
  requiresStructuredOutput: boolean;
  requiresTools: boolean;
  requiresImage: boolean;
}

const PREMIUM_CATEGORIES: ReadonlySet<TaskCategory> = new Set([
  "strategic_reasoning",
  "creative_direction",
  "scriptwriting",
  "campaign_planning",
  "business_analysis",
]);

export function mapCustomerModeToRouting(mode: CustomerQualityMode): RoutingMode {
  if (mode === "FAST") return "economy";
  if (mode === "CINEMA") return "premium";
  return "balanced";
}

export function classifyTask(prompt: string, explicitCategory?: TaskCategory): TaskRequirements {
  const lower = prompt.toLowerCase();
  let category: TaskCategory = explicitCategory ?? "simple_conversation";

  if (!explicitCategory) {
    if (lower.includes("script") || lower.includes("storyboard") || lower.includes("scene")) {
      category = "scriptwriting";
    } else if (lower.includes("campaign") || lower.includes("rollout")) {
      category = "campaign_planning";
    } else if (lower.includes("strategy") || lower.includes("revenue") || lower.includes("ceo")) {
      category = "strategic_reasoning";
    } else if (lower.includes("summarize") || lower.includes("summarise")) {
      category = "summarisation";
    } else if (lower.includes("extract") || lower.includes("json")) {
      category = "data_extraction";
    } else if (lower.includes("research") || lower.includes("competitor")) {
      category = "research";
    } else if (lower.includes("creative") || lower.includes("brand")) {
      category = "creative_direction";
    }
  }

  return {
    category,
    requiresPremiumQuality: PREMIUM_CATEGORIES.has(category),
    requiresStructuredOutput: category === "structured_data" || category === "data_extraction",
    requiresTools: false,
    requiresImage: false,
  };
}

export function estimateTokensFromText(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

/**
 * Estimates cash cost in integer cents ONLY when verified pricing is present.
 * Never invents prices for unverified models.
 */
export function estimateModelCostCents(
  inputTokens: number,
  outputTokens: number,
  model: Pick<RegistryModel, "inputPricePer1mCents" | "outputPricePer1mCents">,
): number | null {
  if (model.inputPricePer1mCents === null || model.outputPricePer1mCents === null) {
    return null;
  }
  const inputCost = (inputTokens / 1_000_000) * model.inputPricePer1mCents;
  const outputCost = (outputTokens / 1_000_000) * model.outputPricePer1mCents;
  return Math.max(0, Math.round(inputCost + outputCost));
}

export function filterCapableModels(
  models: readonly RegistryModel[],
  req: TaskRequirements,
): RegistryModel[] {
  return models.filter((m) => {
    if (!m.enabled || !m.available || m.designation === "restricted") return false;
    if (req.requiresStructuredOutput && !m.supportsStructuredOutput) return false;
    if (req.requiresTools && !m.supportsTools) return false;
    if (req.requiresImage && !m.supportsImage) return false;
    return true;
  });
}

export function selectModelForTask(params: {
  models: readonly RegistryModel[];
  requirements: TaskRequirements;
  mode: RoutingMode;
  manualModelId?: string | undefined;
}): RegistryModel | null {
  const capable = filterCapableModels(params.models, params.requirements).filter(
    (model) => !params.requirements.requiresPremiumQuality || model.designation !== "economy",
  );
  if (capable.length === 0) return null;

  if (params.mode === "manual") {
    const matches = capable.filter(
      (m) =>
        m.modelId === params.manualModelId || `${m.provider}:${m.modelId}` === params.manualModelId,
    );
    return matches.length === 1 ? (matches[0] ?? null) : null;
  }

  // Never silently downgrade a task that requires premium quality.
  const effectiveMode: RoutingMode =
    params.mode === "economy" && params.requirements.requiresPremiumQuality
      ? "balanced"
      : params.mode;

  const cost = (m: RegistryModel) =>
    m.inputPricePer1mCents === null || m.outputPricePer1mCents === null
      ? Number.MAX_SAFE_INTEGER
      : m.inputPricePer1mCents + m.outputPricePer1mCents;
  const byCost = (a: RegistryModel, b: RegistryModel) =>
    cost(a) - cost(b) || a.provider.localeCompare(b.provider) || a.modelId.localeCompare(b.modelId);
  const byQuality = (a: RegistryModel, b: RegistryModel) =>
    (b.qualityScore ?? 0) - (a.qualityScore ?? 0) || byCost(a, b);

  if (effectiveMode === "economy") {
    const economy = capable.filter((m) => m.designation === "economy");
    return (economy.length ? economy : capable).toSorted(byCost)[0] ?? null;
  }

  if (effectiveMode === "premium") {
    const premium = capable.filter((m) => m.designation === "premium");
    return (premium.length ? premium : capable).toSorted(byQuality)[0] ?? null;
  }

  const preferred = capable.filter((m) => m.designation === "preferred");
  return (preferred.length ? preferred : capable).toSorted(byQuality)[0] ?? null;
}

export function selectFallbackModel(
  models: readonly RegistryModel[],
  requirements: TaskRequirements,
  failedModelId: string,
): RegistryModel | null {
  const capable = filterCapableModels(models, requirements).filter(
    (m) => m.modelId !== failedModelId,
  );
  if (capable.length === 0) return null;
  return capable.find((m) => m.designation === "backup") ?? capable[0] ?? null;
}

/**
 * Redacts API keys, Bearer tokens, and secret-like strings before sending prompts to external gateways.
 */
export function redactSensitiveContext(text: string): string {
  return text
    .replace(
      /\b(sk|nk|rk|pk_live|sk_live|whsec|sb_secret|ghp)_[A-Za-z0-9_-]{8,}\b/g,
      "[REDACTED_SECRET]",
    )
    .replace(/Bearer\s+[A-Za-z0-9._-]{12,}/gi, "Bearer [REDACTED_TOKEN]")
    .replace(/(password|api_key|apikey|secret)\s*[:=]\s*["']?[^\s"']{4,}/gi, "$1=[REDACTED]");
}
