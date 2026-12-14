import type { SupabaseClient } from "@supabase/supabase-js";
import {
  classifyTask,
  estimateModelCostCents,
  estimateTokensFromText,
  redactSensitiveContext,
  selectModelForTask,
  type RegistryModel,
  type RoutingMode,
  type TaskCategory,
} from "@/domain/ai-router";
import { executeNeokensChat, getNeokensConfig } from "./neokens.server";
import { runRoutedTextTask } from "./model-router.server";
import { newRequestId } from "@/lib/logger";

export interface IntelligenceRunParams {
  db?: SupabaseClient | undefined;
  workspaceId?: string | undefined;
  userId?: string | undefined;
  projectId?: string | undefined;
  agentId?: string | undefined;
  taskCategory?: TaskCategory | undefined;
  routingMode?: RoutingMode | undefined;
  manualModelId?: string | undefined;
  instructions: string;
  prompt: string;
  cacheNamespace?: string | undefined;
  cacheKey?: string | undefined;
  skipCache?: boolean | undefined;
}

export interface IntelligenceRunResult {
  requestId: string;
  text: string;
  provider: string;
  modelId: string;
  taskCategory: TaskCategory;
  routingMode: RoutingMode;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  estimatedCostCents: number | null;
  cacheHit: boolean;
  latencyMs: number;
}

const FALLBACK_BALANCED_MODEL: RegistryModel = {
  provider: "neokens",
  modelId: "openai/gpt-6.1-sol",
  displayName: "GPT-6.1 Sol",
  modelFamily: "gpt",
  supportsTools: true,
  supportsStreaming: true,
  supportsImage: true,
  supportsAudio: false,
  supportsStructuredOutput: true,
  available: true,
  enabled: true,
  designation: "preferred",
  inputPricePer1mCents: null,
  outputPricePer1mCents: null,
  qualityScore: 0.9,
};

const DEFAULT_FALLBACK_MODELS: readonly RegistryModel[] = [
  {
    provider: "neokens",
    modelId: "openai/gpt-5.4-nano",
    displayName: "GPT-5.4 Nano",
    modelFamily: "gpt",
    supportsTools: true,
    supportsStreaming: true,
    supportsImage: false,
    supportsAudio: false,
    supportsStructuredOutput: true,
    available: true,
    enabled: true,
    designation: "economy",
    inputPricePer1mCents: null,
    outputPricePer1mCents: null,
    qualityScore: 0.72,
  },
  FALLBACK_BALANCED_MODEL,
];

// Simple circuit breaker per provider
const CIRCUIT_OPEN_UNTIL = new Map<string, number>();

export async function executeIntelligentTask(
  params: IntelligenceRunParams,
): Promise<IntelligenceRunResult> {
  const requestId = newRequestId();
  const requirements = classifyTask(params.prompt, params.taskCategory);
  const mode: RoutingMode = params.routingMode ?? "balanced";
  const safeInstructions = redactSensitiveContext(params.instructions);
  const safePrompt = redactSensitiveContext(params.prompt);
  const estInputTokens = estimateTokensFromText(`${safeInstructions}\n${safePrompt}`);

  // 1. Check workspace-isolated cache (Layers 1-3)
  if (!params.skipCache && params.cacheKey && params.db && params.workspaceId) {
    const { data: cached } = await params.db
      .from("model_response_cache")
      .select("response_text, model, expires_at")
      .eq("cache_key", `${params.workspaceId}:${params.cacheKey}`)
      .maybeSingle();

    if (
      cached &&
      typeof cached.response_text === "string" &&
      typeof cached.expires_at === "string" &&
      new Date(cached.expires_at).getTime() > Date.now()
    ) {
      await params.db.from("ai_execution_logs").insert({
        request_id: requestId,
        workspace_id: params.workspaceId,
        user_id: params.userId ?? null,
        project_id: params.projectId ?? null,
        agent_id: params.agentId ?? null,
        task_category: requirements.category,
        routing_mode: mode,
        provider: "cache",
        model_id: String(cached.model ?? "cache"),
        input_tokens: 0,
        output_tokens: 0,
        cached_tokens: estInputTokens,
        estimated_cost_usd_cents: 0,
        actual_cost_usd_cents: 0,
        latency_ms: 0,
        status: "succeeded",
        cache_hit: true,
      });

      return {
        requestId,
        text: cached.response_text,
        provider: "cache",
        modelId: String(cached.model ?? "cache"),
        taskCategory: requirements.category,
        routingMode: mode,
        inputTokens: 0,
        outputTokens: 0,
        cachedTokens: estInputTokens,
        estimatedCostCents: 0,
        cacheHit: true,
        latencyMs: 0,
      };
    }
  }

  // 2. Check configured budget limits (if DB + workspaceId present)
  if (params.db && params.workspaceId) {
    const [{ data: cfg, error: configError }, { data: todayLogs, error: logsError }] =
      await Promise.all([
        params.db
          .from("neokens_gateway_config")
          .select("daily_limit_cents,weekly_limit_cents,monthly_limit_cents,status")
          .eq("workspace_id", params.workspaceId)
          .maybeSingle(),
        params.db
          .from("ai_execution_logs")
          .select("actual_cost_usd_cents, estimated_cost_usd_cents")
          .eq("workspace_id", params.workspaceId)
          .gte("created_at", `${new Date().toISOString().slice(0, 10)}T00:00:00Z`),
      ]);

    if (configError || logsError || !cfg) throw new Error("AI spending configuration unavailable");
    if (cfg.weekly_limit_cents === 0 || cfg.monthly_limit_cents === 0)
      throw new Error("AI spending is disabled by the configured budget");
    const dailyLimit = Number(cfg.daily_limit_cents);
    if (!Number.isSafeInteger(dailyLimit) || dailyLimit < 0)
      throw new Error("Invalid AI spending limit");
    let spentToday = 0;
    for (const row of todayLogs ?? []) {
      spentToday += Number(row.actual_cost_usd_cents ?? row.estimated_cost_usd_cents ?? 0);
    }
    if (dailyLimit === 0 || (dailyLimit > 0 && spentToday >= dailyLimit)) {
      const code =
        dailyLimit === 0 ? "emergency_spending_stop_active" : "daily_budget_limit_reached";
      await params.db.from("ai_execution_logs").insert({
        request_id: requestId,
        workspace_id: params.workspaceId,
        agent_id: params.agentId ?? null,
        task_category: requirements.category,
        routing_mode: mode,
        provider: "none",
        model_id: "none",
        status: "budget_blocked",
        error_code: code,
      });
      throw new Error(
        dailyLimit === 0
          ? "Emergency Spending Stop is active (daily limit is $0.00). Restore budget in Model Command Centre."
          : "Daily AI budget limit reached. Adjust budget in Model Command Centre.",
      );
    }
  }

  // 3. Load Registry Models (or default fallback)
  let registryModels: RegistryModel[] = [...DEFAULT_FALLBACK_MODELS];
  if (params.db && params.workspaceId) {
    const { data: rows, error: registryError } = await params.db
      .from("ai_model_registry")
      .select("*")
      .eq("workspace_id", params.workspaceId)
      .eq("enabled", true);
    if (registryError) throw new Error("AI model registry unavailable");
    if (rows && rows.length > 0) {
      registryModels = rows.map((r) => ({
        provider: String(r.provider),
        modelId: String(r.model_id),
        displayName: String(r.display_name),
        modelFamily: String(r.model_family ?? "general"),
        supportsTools: Boolean(r.supports_tools),
        supportsStreaming: Boolean(r.supports_streaming),
        supportsImage: Boolean(r.supports_image),
        supportsAudio: Boolean(r.supports_audio),
        supportsStructuredOutput: Boolean(r.supports_structured_output),
        available: Boolean(r.available),
        enabled: Boolean(r.enabled),
        designation:
          r.designation === "preferred" ||
          r.designation === "backup" ||
          r.designation === "economy" ||
          r.designation === "premium" ||
          r.designation === "restricted"
            ? r.designation
            : "none",
        inputPricePer1mCents:
          typeof r.input_price_per_1m_cents === "number" ? r.input_price_per_1m_cents : null,
        outputPricePer1mCents:
          typeof r.output_price_per_1m_cents === "number" ? r.output_price_per_1m_cents : null,
      }));
    }
  }

  const chosen: RegistryModel =
    selectModelForTask({
      models: registryModels,
      requirements,
      mode,
      manualModelId: params.manualModelId,
    }) ?? FALLBACK_BALANCED_MODEL;

  const neokensCfg = getNeokensConfig();
  const neokensOpenUntil = CIRCUIT_OPEN_UNTIL.get("neokens") ?? 0;
  const canUseNeokens =
    neokensCfg.configured && chosen.provider === "neokens" && Date.now() > neokensOpenUntil;

  let text = "";
  let usedProvider = chosen.provider;
  let usedModel = chosen.modelId;
  let inputTokens = estInputTokens;
  let outputTokens = 0;
  let cachedTokens = 0;
  let latencyMs = 0;
  let status: "succeeded" | "fallback_succeeded" = "succeeded";

  if (canUseNeokens) {
    try {
      const res = await executeNeokensChat({
        model: chosen.modelId,
        systemInstructions: safeInstructions,
        userPrompt: safePrompt,
      });
      text = res.text;
      inputTokens = res.inputTokens || estInputTokens;
      outputTokens = res.outputTokens || estimateTokensFromText(text);
      cachedTokens = res.cachedTokens;
      latencyMs = res.latencyMs;
    } catch {
      CIRCUIT_OPEN_UNTIL.set("neokens", Date.now() + 60_000);
      const started = Date.now();
      const gw = await runRoutedTextTask({
        ...(params.db ? { db: params.db } : {}),
        ...(params.workspaceId ? { workspaceId: params.workspaceId } : {}),
        taskKind: requirements.category,
        tier: requirements.requiresPremiumQuality ? "high_reasoning" : "balanced",
        instructions: safeInstructions,
        prompt: safePrompt,
      });
      text = gw.text;
      usedProvider = "neokens";
      usedModel = gw.model;
      outputTokens = estimateTokensFromText(text);
      latencyMs = Date.now() - started;
      status = "fallback_succeeded";
    }
  } else {
    const started = Date.now();
    const gw = await runRoutedTextTask({
      ...(params.db ? { db: params.db } : {}),
      ...(params.workspaceId ? { workspaceId: params.workspaceId } : {}),
      taskKind: requirements.category,
      tier:
        mode === "economy" && !requirements.requiresPremiumQuality
          ? "fast_cheap"
          : requirements.requiresPremiumQuality
            ? "high_reasoning"
            : "balanced",
      instructions: safeInstructions,
      prompt: safePrompt,
    });
    text = gw.text;
    usedProvider = "neokens";
    usedModel = gw.model;
    outputTokens = estimateTokensFromText(text);
    latencyMs = Date.now() - started;
  }

  const actualModel = registryModels.find(
    (m) => m.provider === usedProvider && m.modelId === usedModel,
  );
  const estCost = actualModel
    ? estimateModelCostCents(inputTokens, outputTokens, actualModel)
    : null;

  if (params.db && params.workspaceId) {
    await params.db.from("ai_execution_logs").insert({
      request_id: requestId,
      workspace_id: params.workspaceId,
      user_id: params.userId ?? null,
      project_id: params.projectId ?? null,
      agent_id: params.agentId ?? null,
      task_category: requirements.category,
      routing_mode: mode,
      provider: usedProvider,
      model_id: usedModel,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      cached_tokens: cachedTokens,
      estimated_cost_usd_cents: estCost,
      actual_cost_usd_cents: null,
      latency_ms: latencyMs,
      status,
      cache_hit: false,
    });

    if (params.cacheKey) {
      const namespacedKey = `${params.workspaceId}:${params.cacheKey}`;
      const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
      await params.db.from("model_response_cache").upsert({
        cache_key: namespacedKey,
        model: usedModel,
        response_text: text,
        expires_at: expiresAt,
      });
      await params.db.from("ai_cache_metadata").upsert({
        workspace_id: params.workspaceId,
        fingerprint: params.cacheKey,
        namespace: params.cacheNamespace ?? "default",
        model_id: usedModel,
        provider: usedProvider,
        expires_at: expiresAt,
        last_accessed_at: new Date().toISOString(),
      });
    }
  }

  return {
    requestId,
    text,
    provider: usedProvider,
    modelId: usedModel,
    taskCategory: requirements.category,
    routingMode: mode,
    inputTokens,
    outputTokens,
    cachedTokens,
    estimatedCostCents: estCost,
    cacheHit: false,
    latencyMs,
  };
}
