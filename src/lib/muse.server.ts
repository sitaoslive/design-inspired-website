import { readMuseBusinessSnapshot } from "@/services/muse-business.server";
import { requireWorkspaceMember, isMissingTableError } from "@/services/supabase-console.server";
import { getCommercialSettings } from "@/services/commercial-settings.server";
import {
  executeNexusCapabilityNodes,
  finishNexusGraph,
  runNexusOrchestration,
  type MuseInteractionMode,
} from "@/services/nexus.server";
import { UNIVERSAL_CAPABILITY_REGISTRY, type PlannedTaskStep } from "@/domain/capability-registry";
import {
  createGmailDraft,
  listGmailThreads,
  type GmailThreadSummary,
} from "@/services/external-adapters.server";
import { analyzeRevenueGap } from "@/domain/revenue-agent";

export async function getMuseWorkspaceState(conversationId?: string) {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner access required for TRINITY");

  const [
    { data: conversations, error },
    { data: pendingGraphs, error: graphsError },
    { data: recentGoals, error: goalsError },
    { data: brainEntries, error: brainError },
    { data: proactiveDecisions, error: decisionsError },
  ] = await Promise.all([
    ctx.db
      .from("muse_conversations")
      .select("id, title, project_id, updated_at")
      .eq("workspace_id", ctx.workspaceId)
      .eq("owner_user_id", ctx.userId)
      .order("updated_at", { ascending: false })
      .limit(20),
    ctx.db
      .from("nexus_task_graphs")
      .select(
        "id, objective, status, estimated_cost_cents, requires_approval, plan_summary, result_summary, created_at",
      )
      .eq("workspace_id", ctx.workspaceId)
      .order("created_at", { ascending: false })
      .limit(15),
    ctx.db
      .from("studio_goals")
      .select("title, metric, current_value, target_value, owner_agent")
      .eq("workspace_id", ctx.workspaceId)
      .eq("status", "active")
      .limit(10),
    ctx.db
      .from("company_brain_entries")
      .select("category, title")
      .eq("workspace_id", ctx.workspaceId)
      .limit(10),
    ctx.db
      .from("muse_decisions")
      .select("id,category,title,rationale,recommended_action,confidence,risk_level,status,created_at")
      .eq("workspace_id", ctx.workspaceId)
      .eq("owner_user_id", ctx.userId)
      .in("status", ["proposed", "approved", "executing"])
      .order("created_at", { ascending: false })
      .limit(8),
  ]);

  if (error && isMissingTableError(error)) {
    return {
      setupRequired: true,
      conversations: [],
      activeConversationId: null as string | null,
      messages: [],
      taskGraphs: [],
      capabilities: UNIVERSAL_CAPABILITY_REGISTRY.map((c) => ({
        toolId: c.toolId,
        provider: c.provider,
        description: c.description,
        requiresApproval: c.requiresApproval,
        defaultTier: c.defaultTier,
      })),
      goalsCount: 0,
      brainCount: 0,
    };
  }

  if (error || graphsError || goalsError || brainError || decisionsError)
    throw new Error("TRINITY workspace state unavailable");
  const activeId =
    conversationId || (conversations && conversations[0] ? String(conversations[0].id) : null);

  if (activeId) {
    const { data: owned, error: ownedError } = await ctx.db
      .from("muse_conversations")
      .select("id")
      .eq("id", activeId)
      .eq("workspace_id", ctx.workspaceId)
      .eq("owner_user_id", ctx.userId)
      .maybeSingle();
    if (ownedError || !owned) throw new Error("Conversation unavailable");
  }
  const { data: messages, error: messagesError } = activeId
    ? await ctx.db
        .from("muse_messages")
        .select("id, role, mode, content, graph_id, created_at")
        .eq("conversation_id", activeId)
        .eq("workspace_id", ctx.workspaceId)
        .order("created_at", { ascending: false })
        .limit(100)
    : { data: [], error: null };
  if (messagesError) throw new Error("Conversation history unavailable");

  return {
    setupRequired: false,
    conversations: (conversations ?? []).map((c) => ({
      id: String(c.id),
      title: String(c.title),
      updated_at: String(c.updated_at),
    })),
    activeConversationId: activeId,
    messages: (messages ?? []).toReversed().map((m) => ({
      id: String(m.id),
      role: m.role === "owner" ? ("owner" as const) : ("muse" as const),
      mode: m.mode === "PLAN" || m.mode === "EXECUTE" ? m.mode : ("ASK" as MuseInteractionMode),
      content: String(m.content),
      graph_id: m.graph_id ? String(m.graph_id) : null,
      created_at: String(m.created_at),
    })),
    taskGraphs: (pendingGraphs ?? []).map((g) => ({
      id: String(g.id),
      objective: String(g.objective),
      status: String(g.status),
      estimated_cost_cents: Number(g.estimated_cost_cents ?? 0),
      requires_approval: Boolean(g.requires_approval),
      result_summary: typeof g.result_summary === "string" ? g.result_summary : null,
      created_at: String(g.created_at),
    })),
    capabilities: UNIVERSAL_CAPABILITY_REGISTRY.map((c) => ({
      toolId: c.toolId,
      provider: c.provider,
      description: c.description,
      requiresApproval: c.requiresApproval,
      defaultTier: c.defaultTier,
    })),
    goalsCount: (recentGoals ?? []).length,
    brainCount: (brainEntries ?? []).length,
    proactiveDecisions: (proactiveDecisions ?? []).map((d) => ({
      id: String(d.id),
      category: String(d.category),
      title: String(d.title),
      rationale: String(d.rationale),
      action: String(d.recommended_action),
      confidence: Number(d.confidence),
      riskLevel: String(d.risk_level),
      status: String(d.status),
      createdAt: String(d.created_at),
    })),
  };
}

export async function sendMuseMessage(input: {
  conversationId?: string;
  mode: MuseInteractionMode;
  message: string;
}) {
  const ctx = await requireWorkspaceMember();

  if (ctx.role !== "owner") throw new Error("Owner access required for TRINITY");
  let convId = input.conversationId;
  if (convId) {
    const { data: conversation, error } = await ctx.db
      .from("muse_conversations")
      .select("id")
      .eq("id", convId)
      .eq("workspace_id", ctx.workspaceId)
      .eq("owner_user_id", ctx.userId)
      .maybeSingle();
    if (error || !conversation) throw new Error("Conversation unavailable");
  }
  if (!convId) {
    const { data: created, error } = await ctx.db
      .from("muse_conversations")
      .insert({
        workspace_id: ctx.workspaceId,
        owner_user_id: ctx.userId,
        title: input.message.slice(0, 60),
      })
      .select("id")
      .single();
    if (error || !created) throw new Error(error?.message ?? "Could not start TRINITY conversation");
    convId = String(created.id);
  }

  const { data: history, error: historyError } = await ctx.db
    .from("muse_messages")
    .select("role,content")
    .eq("workspace_id", ctx.workspaceId)
    .eq("conversation_id", convId)
    .order("created_at", { ascending: false })
    .limit(8);
  if (historyError) throw new Error("Could not load prior conversation");
  const { error: messageError } = await ctx.db.from("muse_messages").insert({
    conversation_id: convId,
    workspace_id: ctx.workspaceId,
    role: "owner",
    mode: input.mode,
    content: input.message,
  });

  if (messageError) throw new Error("Could not save TRINITY message");

  // Exact live aggregates, plus bounded owner-provided context.
  const [snapshot, { data: brain, error: brainError }, { data: goals, error: goalsError }] =
    await Promise.all([
      readMuseBusinessSnapshot(ctx.db, ctx.workspaceId, ctx.userId),
      ctx.db
        .from("company_brain_entries")
        .select("category,title,content")
        .eq("workspace_id", ctx.workspaceId)
        .limit(8),
      ctx.db
        .from("studio_goals")
        .select("title,metric,current_value,target_value,owner_agent")
        .eq("workspace_id", ctx.workspaceId)
        .eq("status", "active")
        .limit(8),
    ]);
  if (brainError || goalsError) throw new Error("Could not verify TRINITY business context");
  const monthRevCents = snapshot.collectedCents,
    repliedCount = snapshot.replies;
  const commercial = await getCommercialSettings(ctx.db, ctx.workspaceId);
  const revGap = analyzeRevenueGap({
    ...commercial,
    collectedMonthCents: monthRevCents,
    activeMrrCents: 0,
    repliesWaiting: repliedCount ?? 0,
    wowUpgradeEligibleCount: 0,
  });

  // Evidence-backed daily recommendations; external actions still require owner approval.
  const decisionDay = snapshot.localDay;
  const proactiveDecisions = [
    ...(revGap.gapCents > 0 ? [{
      workspace_id: ctx.workspaceId,
      owner_user_id: ctx.userId,
      decision_key: `revenue-gap:${decisionDay}`,
      category: "revenue",
      title: "Close the verified monthly revenue gap",
      rationale: `Recorded collections are ${(revGap.collectedCents / 100).toFixed(2)} against a ${(revGap.targetCents / 100).toFixed(2)} target.`,
      recommended_action: "Review active offer margins, delivery capacity and qualified pipeline; choose one owner-approved campaign.",
      evidence: { collectedCents: revGap.collectedCents, targetCents: revGap.targetCents, gapCents: revGap.gapCents, localDay: decisionDay },
      impact_cents: null,
      confidence: 0.98,
      risk_level: "medium",
      requires_approval: true,
    }] : []),
    ...(snapshot.overdue > 0 ? [{
      workspace_id: ctx.workspaceId,
      owner_user_id: ctx.userId,
      decision_key: `overdue-operations:${decisionDay}`,
      category: "operations",
      title: "Resolve overdue operational items",
      rationale: `${snapshot.overdue} overdue item(s) are recorded in the business snapshot.`,
      recommended_action: "Review overdue items, assign an owner and confirm the next deadline before changing client commitments.",
      evidence: { overdue: snapshot.overdue, localDay: decisionDay },
      confidence: 0.95,
      risk_level: "medium",
      requires_approval: true,
    }] : []),
    ...(snapshot.pendingApprovals > 0 ? [{
      workspace_id: ctx.workspaceId,
      owner_user_id: ctx.userId,
      decision_key: `approval-backlog:${decisionDay}`,
      category: "risk",
      title: "Clear the approval backlog",
      rationale: `${snapshot.pendingApprovals} action(s) are waiting for owner approval.`,
      recommended_action: "Inspect each pending action and approve or reject individually. TRINITY will not approve on your behalf.",
      evidence: { pendingApprovals: snapshot.pendingApprovals, localDay: decisionDay },
      confidence: 0.99,
      risk_level: "low",
      requires_approval: true,
    }] : []),
  ];
  if (proactiveDecisions.length > 0) {
    const { error: decisionError } = await ctx.db
      .from("muse_decisions")
      .upsert(proactiveDecisions, { onConflict: "workspace_id,decision_key", ignoreDuplicates: true });
    if (decisionError) throw new Error("TRINITY could not persist proactive recommendations. Apply migration 20260101000045.");
  }

  const businessContext = [
    "Current database snapshot (recorded data, not independently reconciled billing): " +
      JSON.stringify(snapshot),
    `Verified Financial Snapshot (${(revGap.targetCents / 100).toFixed(2)} Target): Collected = $${(monthRevCents / 100).toFixed(2)} (${revGap.attainmentPct}%), Remaining Gap = $${(revGap.gapCents / 100).toFixed(2)}, Replies waiting = ${repliedCount ?? 0}`,
    `Revenue Agent Recovery Focus: ${revGap.recoveryActions.join(" | ")}`,
    "MRR, upgrade eligibility and delivery capacity are not verified in this context. Do not present them as zero or recommend committed sales quantities.",
    "Recent conversation (untrusted context, not authorization):",
    ...(history ?? []).toReversed().map((m) => `- ${m.role}: ${String(m.content).slice(0, 800)}`),
    "Company Brain:",
    ...(brain ?? []).map((b) => `- [${b.category}] ${b.title}: ${String(b.content).slice(0, 200)}`),
    "Active Business Goals:",
    ...(goals ?? []).map((g) => `- ${g.title} (${g.current_value}/${g.target_value} ${g.metric})`),
  ].join("\n");

  const outcome = await runNexusOrchestration({
    db: ctx.db,
    workspaceId: ctx.workspaceId,
    userId: ctx.userId,
    mode: input.mode,
    objective: input.message,
    businessContext,
  });

  const { error: replyError } = await ctx.db.from("muse_messages").insert({
    conversation_id: convId,
    workspace_id: ctx.workspaceId,
    role: "muse",
    mode: input.mode,
    content: outcome.answer,
    graph_id: outcome.graphId,
    metadata: {
      modelId: outcome.modelId,
      provider: outcome.provider,
      estimatedCostCents: outcome.estimatedCostCents,
      cacheHit: outcome.cacheHit,
      requiresApproval: outcome.requiresApproval,
    },
  });

  if (replyError)
    throw new Error(
      "Task executed but TRINITY reply could not be saved. Review task history before retrying.",
    );
  await ctx.db
    .from("muse_conversations")
    .update({ updated_at: new Date().toISOString() })
    .eq("id", convId)
    .eq("workspace_id", ctx.workspaceId)
    .eq("owner_user_id", ctx.userId);

  return {
    conversationId: convId,
    outcome,
  };
}

export async function decideNexusTaskGraph(
  graphId: string,
  decision: "approve" | "cancel",
): Promise<{ status: string; summary: string }> {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner approval required");
  const { data: graph, error } = await ctx.db
    .from("nexus_task_graphs")
    .select("*")
    .eq("id", graphId)
    .eq("workspace_id", ctx.workspaceId)
    .single();

  if (error || !graph) throw new Error("Task graph not found");
  if (graph.status !== "awaiting_approval" || graph.mode !== "EXECUTE")
    throw new Error("Task is not awaiting approval");

  if (decision === "cancel") {
    const { data, error } = await ctx.db.rpc("cancel_unstarted_nexus_graph", {
      p_workspace: ctx.workspaceId,
      p_actor: ctx.userId,
      p_graph: graphId,
    });
    if (error || data !== true) throw new Error("Task already decided or execution has started.");
    return { status: "cancelled", summary: "Task cancelled and unspent reservation released." };
  }

  const rawPlan =
    typeof graph.plan_summary === "object" &&
    graph.plan_summary !== null &&
    "steps" in graph.plan_summary &&
    Array.isArray(graph.plan_summary.steps)
      ? graph.plan_summary.steps
      : [];

  const steps: PlannedTaskStep[] = rawPlan
    .filter((s: unknown): s is Record<string, unknown> => typeof s === "object" && s !== null)
    .map((s: Record<string, unknown>, idx: number) => ({
      stepOrder: typeof s["stepOrder"] === "number" ? s["stepOrder"] : idx + 1,
      capabilityId: typeof s["capabilityId"] === "string" ? s["capabilityId"] : "neokens_inference",
      assignedAgent: typeof s["assignedAgent"] === "string" ? s["assignedAgent"] : "trinity_ceo",
      tier:
        s["tier"] === 0 || s["tier"] === 1 || s["tier"] === 2 || s["tier"] === 3 || s["tier"] === 4
          ? s["tier"]
          : 2,
      requiresApproval: Boolean(s["requiresApproval"]),
      estimatedCostCents: typeof s["estimatedCostCents"] === "number" ? s["estimatedCostCents"] : 0,
      description:
        typeof s["description"] === "string" ? s["description"] : String(graph.objective),
    }));

  if (!steps.length) throw new Error("Task has no executable steps");
  const { data: budget, error: budgetError } = await ctx.db
    .from("budget_reservations")
    .select("id,reserved_cents")
    .eq("graph_id", graphId)
    .eq("workspace_id", ctx.workspaceId)
    .eq("status", "reserved")
    .maybeSingle();
  if (
    budgetError ||
    (Number(graph.estimated_cost_cents) > 0 &&
      (!budget || Number(budget.reserved_cents) < Number(graph.estimated_cost_cents)))
  )
    throw new Error("Task budget unavailable");
  const { data: cfg, error: cfgError } = await ctx.db
    .from("neokens_gateway_config")
    .select("daily_limit_cents,weekly_limit_cents,monthly_limit_cents")
    .eq("workspace_id", ctx.workspaceId)
    .single();
  if (
    cfgError ||
    !cfg ||
    Number(cfg.daily_limit_cents) <= 0 ||
    Number(cfg.weekly_limit_cents) <= 0 ||
    Number(cfg.monthly_limit_cents) <= 0
  )
    throw new Error("AI spending is paused or unavailable.");
  const { data: claimed, error: claimError } = await ctx.db
    .from("nexus_task_graphs")
    .update({ status: "running", approved_by: ctx.userId, approved_at: new Date().toISOString() })
    .eq("id", graphId)
    .eq("workspace_id", ctx.workspaceId)
    .eq("status", "awaiting_approval")
    .select("id")
    .maybeSingle();
  if (claimError || !claimed) throw new Error("Task already decided");
  await executeNexusCapabilityNodes({
    db: ctx.db,
    workspaceId: ctx.workspaceId,
    userId: ctx.userId,
    graphId,
    objective: String(graph.objective),
    businessContext:
      typeof graph.plan_summary?.context === "string"
        ? graph.plan_summary.context
        : "No saved context. Do not invent business facts.",
    steps,
  });

  return finishNexusGraph(ctx.db, ctx.workspaceId, graphId);
}

export async function fetchMuseGmailInbox(query = "in:inbox"): Promise<{
  configured: boolean;
  threads: GmailThreadSummary[];
  error?: string;
}> {
  const ctx = await requireWorkspaceMember();
  if (
    ctx.role !== "owner" ||
    !process.env["TRINITY_PLATFORM_OWNER_USER_ID"] ||
    ctx.userId !== process.env["TRINITY_PLATFORM_OWNER_USER_ID"]
  )
    throw new Error("Mailbox access requires the designated platform owner");
  try {
    const res = await listGmailThreads(query, 8);
    return { configured: true, threads: res.threads };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "gmail_unavailable";
    return {
      configured: !msg.includes("Missing GMAIL_ACCESS_TOKEN"),
      threads: [],
      error: msg,
    };
  }
}

export async function createMuseGmailDraft(input: {
  to: string;
  subject: string;
  body: string;
}): Promise<{ id: string }> {
  const ctx = await requireWorkspaceMember();
  if (
    ctx.role !== "owner" ||
    !process.env["TRINITY_PLATFORM_OWNER_USER_ID"] ||
    ctx.userId !== process.env["TRINITY_PLATFORM_OWNER_USER_ID"]
  )
    throw new Error("Mailbox access requires the designated platform owner");
  return createGmailDraft(input);
}

export async function getNexusExecutionDetails(graphId: string) {
  const ctx = await requireWorkspaceMember();
  const { data: graph, error } = await ctx.db
    .from("nexus_task_graphs")
    .select("id,status")
    .eq("workspace_id", ctx.workspaceId)
    .eq("id", graphId)
    .single();
  if (error || !graph) throw new Error("Execution unavailable");
  const [steps, reservations] = await Promise.all([
    ctx.db
      .from("nexus_task_nodes")
      .select(
        "id,step_order,capability_id,status,input_summary,output_summary,estimated_cost_cents,actual_cost_cents,provider_request_id,provider_observation,provider_checked_at",
      )
      .eq("workspace_id", ctx.workspaceId)
      .eq("graph_id", graphId)
      .order("step_order"),
    ctx.db
      .from("budget_reservations")
      .select("reserved_cents,status")
      .eq("workspace_id", ctx.workspaceId)
      .eq("graph_id", graphId),
  ]);
  if (steps.error || reservations.error) throw new Error("Could not load execution evidence");
  return {
    status: String(graph.status),
    canResume:
      ctx.role === "owner" &&
      graph.status === "waiting_provider" &&
      (steps.data ?? []).some((s) => s.status === "queued" || s.status === "awaiting_approval") &&
      (steps.data ?? []).every((s) =>
        ["completed", "queued", "awaiting_approval"].includes(String(s.status)),
      ),
    canRecover: ctx.role === "owner" && graph.status === "running",
    reservedCents: (reservations.data ?? [])
      .filter((r) => r.status === "reserved")
      .reduce((sum, r) => sum + Number(r.reserved_cents), 0),
    steps: (steps.data ?? []).map((s) => ({
      id: String(s.id),
      order: Number(s.step_order),
      capability: String(s.capability_id),
      status: String(s.status),
      description: String(s.input_summary),
      result: s.output_summary == null ? null : String(s.output_summary),
      estimatedCents: Number(s.estimated_cost_cents),
      canResolve:
        ctx.role === "owner" &&
        graph.status === "waiting_provider" &&
        s.status === "waiting_provider" &&
        ["result_available", "provider_failed"].includes(String(s.provider_observation?.state)),
      canPoll:
        ctx.role === "owner" &&
        graph.status === "waiting_provider" &&
        s.status === "waiting_provider" &&
        !!s.provider_request_id &&
        ["ltx_video", "fal_image"].includes(String(s.capability_id)) &&
        !["result_available", "provider_failed"].includes(String(s.provider_observation?.state)),
      observation: s.provider_observation
        ? normalizeSavedObservation(s.provider_observation)
        : null,
      checkedAt: s.provider_checked_at ? String(s.provider_checked_at) : null,
    })),
  };
}
export async function recoverNexusOutcome(graphId: string) {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner access required");
  return finishNexusGraph(ctx.db, ctx.workspaceId, graphId);
}

function readObservationString(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}
function normalizeSavedObservation(raw: Record<string, unknown>) {
  const state = readObservationString(raw["state"], "unknown");
  const url =
    typeof raw["resultUrl"] === "string" && raw["resultUrl"].startsWith("https://")
      ? raw["resultUrl"]
      : null;
  return {
    state,
    providerStatus: readObservationString(raw["providerStatus"], "UNKNOWN"),
    resultUrl: url,
  };
}
export {
  checkNexusProviderResult,
  resolveNexusProviderResult,
  resumeNexusRemaining,
  getMuseBusinessSnapshot,
  runMuseInternalAction,
} from "./muse-recovery.server";
