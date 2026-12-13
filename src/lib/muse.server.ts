import { isMissingTableError, requireWorkspaceMember } from "@/services/supabase-console.server";
import { runNexusOrchestration, type MuseInteractionMode } from "@/services/nexus.server";
import { executeIntelligentTask } from "@/services/trinity-intelligence.server";
import { UNIVERSAL_CAPABILITY_REGISTRY } from "@/domain/capability-registry";

export async function getMuseWorkspaceState(conversationId?: string) {
  const ctx = await requireWorkspaceMember();

  const [
    { data: conversations, error },
    { data: pendingGraphs },
    { data: recentGoals },
    { data: brainEntries },
  ] = await Promise.all([
    ctx.db
      .from("muse_conversations")
      .select("id, title, project_id, updated_at")
      .eq("workspace_id", ctx.workspaceId)
      .order("updated_at", { ascending: false })
      .limit(20),
    ctx.db
      .from("nexus_task_graphs")
      .select("id, objective, status, estimated_cost_cents, requires_approval, plan_summary, created_at")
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

  const activeId =
    conversationId ||
    (conversations && conversations[0] ? String(conversations[0].id) : null);

  const { data: messages } = activeId
    ? await ctx.db
        .from("muse_messages")
        .select("id, role, mode, content, graph_id, created_at")
        .eq("conversation_id", activeId)
        .eq("workspace_id", ctx.workspaceId)
        .order("created_at", { ascending: true })
        .limit(100)
    : { data: [] };

  return {
    setupRequired: false,
    conversations: (conversations ?? []).map((c) => ({
      id: String(c.id),
      title: String(c.title),
      updated_at: String(c.updated_at),
    })),
    activeConversationId: activeId,
    messages: (messages ?? []).map((m) => ({
      id: String(m.id),
      role: m.role === "owner" ? ("owner" as const) : ("muse" as const),
      mode:
        m.mode === "PLAN" || m.mode === "EXECUTE" ? m.mode : ("ASK" as MuseInteractionMode),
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
  };
}

export async function sendMuseMessage(input: {
  conversationId?: string;
  mode: MuseInteractionMode;
  message: string;
}) {
  const ctx = await requireWorkspaceMember();

  let convId = input.conversationId;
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
    if (error || !created) throw new Error(error?.message ?? "Could not start MUSE conversation");
    convId = String(created.id);
  }

  await ctx.db.from("muse_messages").insert({
    conversation_id: convId,
    workspace_id: ctx.workspaceId,
    role: "owner",
    mode: input.mode,
    content: input.message,
  });

  // Gather compact relevant business context (Token Intelligence)
  const monthStart = `${new Date().toISOString().slice(0, 7)}-01T00:00:00Z`;
  const [{ data: brain }, { data: goals }, { data: payments }, { count: repliedCount }] =
    await Promise.all([
      ctx.db
        .from("company_brain_entries")
        .select("category, title, content")
        .eq("workspace_id", ctx.workspaceId)
        .limit(8),
      ctx.db
        .from("studio_goals")
        .select("title, metric, current_value, target_value, owner_agent")
        .eq("workspace_id", ctx.workspaceId)
        .eq("status", "active")
        .limit(8),
      ctx.db
        .from("payments")
        .select("amount_usd_cents, refunded_usd_cents")
        .eq("workspace_id", ctx.workspaceId)
        .gte("paid_at", monthStart),
      ctx.db
        .from("prospects")
        .select("id", { count: "exact", head: true })
        .eq("workspace_id", ctx.workspaceId)
        .eq("status", "replied"),
    ]);

  let monthRevCents = 0;
  for (const p of payments ?? []) {
    monthRevCents += Number(p.amount_usd_cents ?? 0) - Number(p.refunded_usd_cents ?? 0);
  }

  const businessContext = [
    `Verified Financial Snapshot: Month revenue = $${(monthRevCents / 100).toFixed(2)}, Replies waiting = ${repliedCount ?? 0}`,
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

  await ctx.db.from("muse_messages").insert({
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

  await ctx.db
    .from("muse_conversations")
    .update({ updated_at: new Date().toISOString() })
    .eq("id", convId);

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
  const { data: graph, error } = await ctx.db
    .from("nexus_task_graphs")
    .select("*")
    .eq("id", graphId)
    .eq("workspace_id", ctx.workspaceId)
    .single();

  if (error || !graph) throw new Error("Task graph not found");

  if (decision === "cancel") {
    await ctx.db
      .from("nexus_task_graphs")
      .update({ status: "cancelled", updated_at: new Date().toISOString() })
      .eq("id", graphId);
    await ctx.db
      .from("budget_reservations")
      .update({ status: "released" })
      .eq("graph_id", graphId);
    return { status: "cancelled", summary: "Task cancelled and budget reservation released." };
  }

  const ai = await executeIntelligentTask({
    db: ctx.db,
    workspaceId: ctx.workspaceId,
    userId: ctx.userId,
    agentId: "trinity_ceo",
    taskCategory: "strategic_reasoning",
    routingMode: "balanced",
    instructions:
      "The owner approved this NEXUS execution plan. Provide a concise execution summary and next operational step.",
    prompt: `Approved Objective: ${String(graph.objective)}`,
  });

  await ctx.db
    .from("nexus_task_graphs")
    .update({
      status: "completed",
      approved_by: ctx.userId,
      approved_at: new Date().toISOString(),
      actual_cost_cents: ai.estimatedCostCents ?? 0,
      result_summary: ai.text,
      updated_at: new Date().toISOString(),
    })
    .eq("id", graphId);

  await ctx.db
    .from("nexus_task_nodes")
    .update({ status: "completed" })
    .eq("graph_id", graphId);

  await ctx.db
    .from("budget_reservations")
    .update({ status: "reconciled", actual_cents: ai.estimatedCostCents ?? 0 })
    .eq("graph_id", graphId);

  return { status: "completed", summary: ai.text };
}
