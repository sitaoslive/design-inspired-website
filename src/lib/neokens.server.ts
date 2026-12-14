import { isMissingTableError, requireWorkspaceMember } from "@/services/supabase-console.server";
import {
  executeNeokensChat,
  fetchNeokensBalanceStatus,
  fetchNeokensModels,
  getNeokensConfig,
} from "@/services/neokens.server";
import { generateOptimisationProposals } from "@/services/self-improve.server";
import { getIntegrationsHealth } from "@/services/external-adapters.server";
import type { RoutingMode } from "@/domain/ai-router";

function parseRoutingMode(val: unknown): RoutingMode {
  if (val === "economy" || val === "balanced" || val === "premium" || val === "manual") {
    return val;
  }
  return "balanced";
}

const DEFAULT_AGENTS: ReadonlyArray<{ agentId: string; displayName: string; mode: RoutingMode }> = [
  { agentId: "trinity_ceo", displayName: "Trinity CEO", mode: "premium" },
  { agentId: "executive_assistant", displayName: "Executive Assistant", mode: "economy" },
  { agentId: "strategy_director", displayName: "Strategy Director", mode: "premium" },
  { agentId: "sales_director", displayName: "Sales Director", mode: "balanced" },
  { agentId: "research_director", displayName: "Research Director", mode: "balanced" },
  { agentId: "marketing_director", displayName: "Marketing Director", mode: "balanced" },
  { agentId: "creative_director", displayName: "Creative Director", mode: "premium" },
  { agentId: "video_director", displayName: "Video Director", mode: "premium" },
  { agentId: "image_director", displayName: "Image Director", mode: "balanced" },
  { agentId: "website_director", displayName: "Website Director", mode: "balanced" },
  { agentId: "production_manager", displayName: "Production Manager", mode: "economy" },
  { agentId: "finance_director", displayName: "Finance Director", mode: "balanced" },
  { agentId: "ai_intelligence_director", displayName: "AI Intelligence Director", mode: "premium" },
  { agentId: "quality_director", displayName: "Quality Director", mode: "balanced" },
  {
    agentId: "customer_success_director",
    displayName: "Customer Success Director",
    mode: "economy",
  },
];

export async function getModelCommandCentreData() {
  const ctx = await requireWorkspaceMember();
  const runtimeCfg = getNeokensConfig();
  const balance = await fetchNeokensBalanceStatus();

  const [
    { data: gwCfg, error },
    { data: models },
    { data: agents },
    { data: logs },
    { data: cacheRows },
    { data: prompts },
  ] = await Promise.all([
    ctx.db
      .from("neokens_gateway_config")
      .select("*")
      .eq("workspace_id", ctx.workspaceId)
      .maybeSingle(),
    ctx.db
      .from("ai_model_registry")
      .select("*")
      .eq("workspace_id", ctx.workspaceId)
      .order("display_name"),
    ctx.db
      .from("ai_agent_assignments")
      .select("*")
      .eq("workspace_id", ctx.workspaceId)
      .order("display_name"),
    ctx.db
      .from("ai_execution_logs")
      .select("*")
      .eq("workspace_id", ctx.workspaceId)
      .order("created_at", { ascending: false })
      .limit(50),
    ctx.db.from("ai_cache_metadata").select("*").eq("workspace_id", ctx.workspaceId).limit(100),
    ctx.db
      .from("ai_prompt_templates")
      .select("*")
      .eq("workspace_id", ctx.workspaceId)
      .order("created_at", { ascending: false })
      .limit(30),
  ]);

  if (error && isMissingTableError(error)) {
    return {
      setupRequired: true,
      connection: {
        status: runtimeCfg.configured ? "ready_to_test" : "configuration_required",
        baseUrl: runtimeCfg.baseUrl,
        anthropicUrl: runtimeCfg.anthropicUrl,
        maskedKey: runtimeCfg.maskedKey,
        balanceLabel: balance.balanceLabel,
        balanceReason: balance.reason,
        lastConnectedAt: null as string | null,
        lastRequestAt: null as string | null,
        defaultRoutingMode: "balanced" as RoutingMode,
        manualModelId: null as string | null,
        dailyLimitCents: 5000,
        weeklyLimitCents: 25000,
        monthlyLimitCents: 100000,
      },
      models: [],
      agents: DEFAULT_AGENTS.map((a) => ({
        agent_id: a.agentId,
        display_name: a.displayName,
        routing_mode: a.mode,
        preferred_model_id: null as string | null,
        daily_budget_cents: 1000,
      })),
      logs: [],
      cacheStats: { entries: 0, totalHits: 0, estimatedSavingsCents: 0 },
      costSummary: { todayCents: 0, monthCents: 0, totalCalls: 0, cacheHits: 0 },
      prompts: [],
      proposals: [],
      integrations: getIntegrationsHealth(),
    };
  }

  const todayPrefix = new Date().toISOString().slice(0, 10);
  const monthPrefix = new Date().toISOString().slice(0, 7);
  let todayCents = 0;
  let monthCents = 0;
  let cacheHits = 0;

  for (const row of logs ?? []) {
    const cost = Number(row.actual_cost_usd_cents ?? row.estimated_cost_usd_cents ?? 0);
    const created = String(row.created_at ?? "");
    if (created.startsWith(todayPrefix)) todayCents += cost;
    if (created.startsWith(monthPrefix)) monthCents += cost;
    if (row.cache_hit === true) cacheHits += 1;
  }

  let totalCacheHits = 0;
  let estimatedSavingsCents = 0;
  for (const c of cacheRows ?? []) {
    totalCacheHits += Number(c.hit_count ?? 0);
    estimatedSavingsCents += Number(c.estimated_savings_cents ?? 0);
  }

  const resolvedAgents =
    agents && agents.length > 0
      ? agents.map((a) => ({
          agent_id: String(a.agent_id),
          display_name: String(a.display_name),
          routing_mode: parseRoutingMode(a.routing_mode),
          preferred_model_id:
            typeof a.preferred_model_id === "string" ? a.preferred_model_id : null,
          daily_budget_cents: Number(a.daily_budget_cents ?? 1000),
        }))
      : DEFAULT_AGENTS.map((a) => ({
          agent_id: a.agentId,
          display_name: a.displayName,
          routing_mode: a.mode,
          preferred_model_id: null as string | null,
          daily_budget_cents: 1000,
        }));

  return {
    setupRequired: false,
    connection: {
      status: runtimeCfg.configured
        ? String(gwCfg?.status ?? "disconnected")
        : "configuration_required",
      baseUrl: runtimeCfg.baseUrl,
      anthropicUrl: runtimeCfg.anthropicUrl,
      maskedKey: runtimeCfg.maskedKey,
      balanceLabel: balance.balanceLabel,
      balanceReason: balance.reason,
      lastConnectedAt:
        typeof gwCfg?.last_connected_at === "string" ? gwCfg.last_connected_at : null,
      lastRequestAt: typeof gwCfg?.last_request_at === "string" ? gwCfg.last_request_at : null,
      defaultRoutingMode:
        gwCfg?.default_routing_mode === "economy" ||
        gwCfg?.default_routing_mode === "premium" ||
        gwCfg?.default_routing_mode === "manual"
          ? gwCfg.default_routing_mode
          : ("balanced" as RoutingMode),
      manualModelId: typeof gwCfg?.manual_model_id === "string" ? gwCfg.manual_model_id : null,
      dailyLimitCents: Number(gwCfg?.daily_limit_cents ?? 5000),
      weeklyLimitCents: Number(gwCfg?.weekly_limit_cents ?? 25000),
      monthlyLimitCents: Number(gwCfg?.monthly_limit_cents ?? 100000),
    },
    models: (models ?? []).map((m) => ({
      id: String(m.id),
      provider: String(m.provider),
      model_id: String(m.model_id),
      display_name: String(m.display_name),
      enabled: Boolean(m.enabled),
      available: Boolean(m.available),
      designation: String(m.designation ?? "none"),
      supports_tools: Boolean(m.supports_tools),
      supports_structured_output: Boolean(m.supports_structured_output),
    })),
    agents: resolvedAgents,
    logs: (logs ?? []).map((l) => ({
      id: String(l.id),
      request_id: String(l.request_id),
      task_category: String(l.task_category),
      routing_mode: String(l.routing_mode),
      provider: String(l.provider),
      model_id: String(l.model_id),
      input_tokens: Number(l.input_tokens ?? 0),
      output_tokens: Number(l.output_tokens ?? 0),
      latency_ms: Number(l.latency_ms ?? 0),
      status: String(l.status),
      cache_hit: Boolean(l.cache_hit),
      created_at: String(l.created_at),
    })),
    cacheStats: {
      entries: (cacheRows ?? []).length,
      totalHits: totalCacheHits,
      estimatedSavingsCents,
    },
    costSummary: {
      todayCents,
      monthCents,
      totalCalls: (logs ?? []).length,
      cacheHits,
    },
    prompts: (prompts ?? []).map((p) => ({
      id: String(p.id),
      slug: String(p.slug),
      version: Number(p.version),
      task_category: String(p.task_category),
      system_instructions: String(p.system_instructions),
    })),
    proposals: await generateOptimisationProposals(ctx.db, ctx.workspaceId),
    integrations: getIntegrationsHealth(),
  };
}

export async function testAndSyncNeokens(overrideKey?: string) {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner access required for AI configuration");
  const cfg = getNeokensConfig(overrideKey);
  const res = await fetchNeokensModels(overrideKey);

  await ctx.db.from("neokens_gateway_config").upsert({
    workspace_id: ctx.workspaceId,
    status: res.ok ? "connected" : cfg.configured ? "error" : "configuration_required",
    base_url: cfg.baseUrl,
    anthropic_url: cfg.anthropicUrl,
    masked_key: cfg.maskedKey,
    ...(res.ok
      ? { last_connected_at: new Date().toISOString(), last_error: null }
      : { last_error: res.error ?? "failed" }),
    updated_at: new Date().toISOString(),
  });

  if (res.ok && res.models.length > 0) {
    const rows = res.models.slice(0, 100).map((m) => ({
      workspace_id: ctx.workspaceId,
      provider: "neokens",
      model_id: m.id,
      display_name: m.id,
      model_family: m.ownedBy,
      available: true,
      enabled: true,
      supports_streaming: true,
      supports_structured_output: !m.id.toLowerCase().includes("mini") ? true : true,
      pricing_source: "neokens_models_catalogue",
    }));
    await ctx.db.from("ai_model_registry").upsert(rows, {
      onConflict: "workspace_id,provider,model_id",
    });
  }

  return {
    ok: res.ok,
    modelCount: res.models.length,
    latencyMs: res.latencyMs,
    error: res.error,
  };
}

export async function runNeokensWizardSmokeTest(modelId: string, overrideKey?: string) {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner access required for AI configuration");
  const res = await executeNeokensChat({
    model: modelId,
    systemInstructions: "Reply with exactly: OK",
    userPrompt: "Ping",
    overrideKey,
    timeoutMs: 15_000,
  });

  await ctx.db
    .from("neokens_gateway_config")
    .update({ last_request_at: new Date().toISOString() })
    .eq("workspace_id", ctx.workspaceId);

  return {
    ok: true,
    reply: res.text.slice(0, 100),
    latencyMs: res.latencyMs,
    tokens: res.inputTokens + res.outputTokens,
  };
}

export async function disconnectNeokensGateway() {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner access required for AI configuration");
  await ctx.db.from("neokens_gateway_config").upsert({
    workspace_id: ctx.workspaceId,
    status: "disconnected",
    updated_at: new Date().toISOString(),
  });
  return { ok: true };
}

export async function updateNeokensRoutingAndBudget(input: {
  defaultRoutingMode: RoutingMode;
  manualModelId?: string | undefined;
  dailyLimitCents: number;
  weeklyLimitCents: number;
  monthlyLimitCents: number;
}) {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner access required for AI configuration");
  const { error } = await ctx.db.from("neokens_gateway_config").upsert({
    workspace_id: ctx.workspaceId,
    default_routing_mode: input.defaultRoutingMode,
    manual_model_id: input.manualModelId ?? null,
    daily_limit_cents: input.dailyLimitCents,
    weekly_limit_cents: input.weeklyLimitCents,
    monthly_limit_cents: input.monthlyLimitCents,
    updated_at: new Date().toISOString(),
  });
  if (error) throw new Error("AI settings could not be saved");
  return { ok: true };
}

export async function setEmergencySpendingStop(enabled: boolean) {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner access required for AI configuration");
  await ctx.db.from("neokens_gateway_config").upsert({
    workspace_id: ctx.workspaceId,
    daily_limit_cents: enabled ? 0 : 5000,
    updated_at: new Date().toISOString(),
  });
  return { ok: true, emergencyStopActive: enabled };
}

export async function clearWorkspaceAiCache() {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner access required for AI configuration");
  await Promise.all([
    ctx.db.from("ai_cache_metadata").delete().eq("workspace_id", ctx.workspaceId),
    ctx.db.from("model_response_cache").delete().like("cache_key", `${ctx.workspaceId}:%`),
  ]);
  return { ok: true };
}
