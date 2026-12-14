import { isMissingTableError, requireWorkspaceMember } from "@/services/supabase-console.server";
import {
  executeNexusCapabilityNodes,
  runNexusOrchestration,
  type MuseInteractionMode,
} from "@/services/nexus.server";
import {
  UNIVERSAL_CAPABILITY_REGISTRY,
  type PlannedTaskStep,
} from "@/domain/capability-registry";
import {
  createGmailDraft,
  listGmailThreads,
  type GmailThreadSummary,
} from "@/services/external-adapters.server";
import { analyzeRevenueGap } from "@/domain/revenue-agent";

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
  if (convId) {
    const { data: conversation, error } = await ctx.db.from("muse_conversations").select("id").eq("id", convId).eq("workspace_id", ctx.workspaceId).maybeSingle();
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
    if (error || !created) throw new Error(error?.message ?? "Could not start MUSE conversation");
    convId = String(created.id);
  }

  const { error: messageError } = await ctx.db.from("muse_messages").insert({
    conversation_id: convId,
    workspace_id: ctx.workspaceId,
    role: "owner",
    mode: input.mode,
    content: input.message,
  });

  if (messageError) throw new Error("Could not save MUSE message");

  // Gather compact relevant business context (Token Intelligence)
  const monthStart = `${new Date().toISOString().slice(0, 7)}-01T00:00:00Z`;
  const [{ data: brain, error: brainError }, { data: goals, error: goalsError }, { data: payments, error: paymentsError }, { count: repliedCount, error: repliesError }] =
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

  if (brainError || goalsError || paymentsError || repliesError) throw new Error("Could not verify MUSE business context");
  let monthRevCents = 0;
  for (const p of payments ?? []) {
    monthRevCents += Number(p.amount_usd_cents ?? 0) - Number(p.refunded_usd_cents ?? 0);
  }

  const revGap = analyzeRevenueGap({
    collectedMonthCents: monthRevCents,
    activeMrrCents: 0,
    repliesWaiting: repliedCount ?? 0,
    wowUpgradeEligibleCount: 0,
  });

  const businessContext = [
    `Verified Financial Snapshot ($40,000 Target): Collected = $${(monthRevCents / 100).toFixed(2)} (${revGap.attainmentPct}%), Remaining Gap = $${(revGap.gapCents / 100).toFixed(2)}, Replies waiting = ${repliedCount ?? 0}`,
    `Revenue Agent Recovery Focus: ${revGap.recoveryActions.join(" | ")}`,
    "MRR, upgrade eligibility and delivery capacity are not verified in this context. Do not present them as zero or recommend committed sales quantities.",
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
      capabilityId:
        typeof s["capabilityId"] === "string" ? s["capabilityId"] : "neokens_inference",
      assignedAgent:
        typeof s["assignedAgent"] === "string" ? s["assignedAgent"] : "trinity_ceo",
      tier:
        s["tier"] === 0 || s["tier"] === 1 || s["tier"] === 2 || s["tier"] === 3 || s["tier"] === 4
          ? s["tier"]
          : 2,
      requiresApproval: Boolean(s["requiresApproval"]),
      estimatedCostCents:
        typeof s["estimatedCostCents"] === "number" ? s["estimatedCostCents"] : 0,
      description:
        typeof s["description"] === "string" ? s["description"] : String(graph.objective),
    }));

  const exec = await executeNexusCapabilityNodes({
    db: ctx.db,
    workspaceId: ctx.workspaceId,
    userId: ctx.userId,
    graphId,
    objective: String(graph.objective),
    businessContext: "Approved by owner in MUSE Command Centre.",
    steps,
  });

  const hasBlocked = exec.reports.some((r) => r.status === "blocked");
  const hasFailed = exec.reports.some((r) => r.status === "failed");
  const finalStatus = hasFailed ? "failed" : hasBlocked ? "blocked" : "completed";
  const summary = exec.reports
    .map((r) => `Step ${r.stepOrder} [${r.capabilityId} · ${r.status}]: ${r.summary}`)
    .join("\n\n");

  await ctx.db
    .from("nexus_task_graphs")
    .update({
      status: finalStatus,
      approved_by: ctx.userId,
      approved_at: new Date().toISOString(),
      actual_cost_cents: exec.totalCostCents,
      result_summary: summary,
      updated_at: new Date().toISOString(),
    })
    .eq("id", graphId);

  await ctx.db
    .from("budget_reservations")
    .update({ status: "reconciled", actual_cents: exec.totalCostCents })
    .eq("graph_id", graphId);

  return { status: finalStatus, summary };
}

export async function fetchMuseGmailInbox(query = "in:inbox"): Promise<{
  configured: boolean;
  threads: GmailThreadSummary[];
  error?: string;
}> {
  await requireWorkspaceMember();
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
  await requireWorkspaceMember();
  return createGmailDraft(input);
}
