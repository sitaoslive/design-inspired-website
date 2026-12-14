import { requireWorkspaceMember } from "@/services/supabase-console.server";
import { executeIntelligentTask } from "@/services/trinity-intelligence.server";
import { readOwnerGrowthContext } from "@/services/trinity-growth.server";
import { getIntegrationsHealth, type AdapterHealth } from "@/services/external-adapters.server";
import { z } from "zod";
import type { CompanyBrainRow, StudioGoalRow } from "@/lib/console-types";

const evidenceSchema = z.object({
  kind: z.string(),
  value: z.number().int(),
  unit: z.enum(["cents", "records"]),
  records: z.array(z.object({ id: z.string(), label: z.string(), detail: z.string() })),
  nextAction: z.string(),
  capturedAt: z.string(),
  collectedCents: z.number().nullable(),
});
export interface AgentTaskRow {
  id: string;
  agent: StudioGoalRow["owner_agent"];
  title: string;
  status: "queued" | "running" | "completed" | "failed";
  result_summary: string | null;
  created_at: string;
  review_id?: string | null;
  evidence: z.infer<typeof evidenceSchema> | null;
}

export async function getBrainAndGoalsData(): Promise<{
  brainEntries: CompanyBrainRow[];
  goals: StudioGoalRow[];
  agentTasks: AgentTaskRow[];
  integrations: AdapterHealth[];
  modelCostThisMonthCents: number;
  cacheHitRatePct: number;
}> {
  const ctx = await requireWorkspaceMember();
  const integrations = getIntegrationsHealth();

  const [
    { data: brain, error },
    { data: goals, error: goalsError },
    { data: tasks, error: tasksError },
    { data: usage, error: usageError },
  ] = await Promise.all([
    ctx.db
      .from("company_brain_entries")
      .select("*")
      .eq("workspace_id", ctx.workspaceId)
      .order("updated_at", { ascending: false }),
    ctx.db
      .from("studio_goals")
      .select("*")
      .eq("workspace_id", ctx.workspaceId)
      .order("created_at", { ascending: false }),
    ctx.db
      .from("agent_tasks")
      .select("id, agent, title, status, result_summary, created_at, review_id, evidence")
      .eq("workspace_id", ctx.workspaceId)
      .order("created_at", { ascending: false })
      .limit(30),
    ctx.db
      .from("model_usage_logs")
      .select("estimated_cost_usd_cents, cache_hit")
      .eq("workspace_id", ctx.workspaceId)
      .gte("created_at", new Date().toISOString().slice(0, 7) + "-01T00:00:00Z")
      .order("created_at", { ascending: false })
      .limit(500),
  ]);

  if (error) throw new Error("Company Brain data unavailable. Check database migrations.");
  if (goalsError || tasksError || usageError) throw new Error("Company Brain data unavailable");
  let totalCost = 0;
  let hits = 0;
  const usageRows = usage ?? [];
  for (const u of usageRows) {
    totalCost += Number(u.estimated_cost_usd_cents ?? 0);
    if (u.cache_hit === true) hits += 1;
  }

  const agentTasks: AgentTaskRow[] = (tasks ?? []).map((t) => ({
    id: String(t.id),
    agent:
      t.agent === "researcher" ||
      t.agent === "demo_director" ||
      t.agent === "closer" ||
      t.agent === "delivery_lead"
        ? t.agent
        : "trinity_ceo",
    title: String(t.title),
    status:
      t.status === "running" || t.status === "completed" || t.status === "failed"
        ? t.status
        : "queued",
    result_summary: typeof t.result_summary === "string" ? t.result_summary : null,
    created_at: String(t.created_at),
    review_id: typeof t.review_id === "string" ? t.review_id : null,
    evidence: t.evidence == null ? null : evidenceSchema.parse(t.evidence),
  }));

  return {
    brainEntries: (brain ?? []).filter((b): b is CompanyBrainRow =>
      Boolean(b && typeof b.id === "string"),
    ),
    goals: (goals ?? []).filter((g): g is StudioGoalRow => Boolean(g && typeof g.id === "string")),
    agentTasks,
    integrations,
    modelCostThisMonthCents: totalCost,
    cacheHitRatePct: usageRows.length > 0 ? Math.round((hits / usageRows.length) * 100) : 0,
  };
}

export async function createBrainEntry(input: {
  category: CompanyBrainRow["category"];
  title: string;
  content: string;
  tags: string[];
}): Promise<{ id: string }> {
  const ctx = await requireWorkspaceMember();
  const { data, error } = await ctx.db
    .from("company_brain_entries")
    .insert({
      workspace_id: ctx.workspaceId,
      category: input.category,
      title: input.title,
      content: input.content,
      tags: input.tags,
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(error?.message ?? "Failed to save brain entry");
  return { id: String(data.id) };
}

export async function createStudioGoal(input: {
  title: string;
  metric: string;
  targetValue: number;
  currentValue: number;
  deadline?: string | undefined;
  ownerAgent: StudioGoalRow["owner_agent"];
}): Promise<{ id: string }> {
  const ctx = await requireWorkspaceMember();
  const { data, error } = await ctx.db
    .from("studio_goals")
    .insert({
      workspace_id: ctx.workspaceId,
      title: input.title,
      metric: input.metric,
      target_value: input.targetValue,
      current_value: input.currentValue,
      deadline: input.deadline || null,
      owner_agent: input.ownerAgent,
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(error?.message ?? "Failed to create goal");
  return { id: String(data.id) };
}

export async function generateTrinityCeoBriefing(focusPrompt: string): Promise<{
  briefing: string;
  model: string;
  cacheHit: boolean;
}> {
  const ctx = await requireWorkspaceMember();
  const monthStart = `${new Date().toISOString().slice(0, 7)}-01T00:00:00Z`;
  const [{ data: brain }, { data: goals }, { data: payments }, { count: repliedCount }] =
    await Promise.all([
      ctx.db
        .from("company_brain_entries")
        .select("category, title, content")
        .eq("workspace_id", ctx.workspaceId)
        .limit(12),
      ctx.db
        .from("studio_goals")
        .select("title, metric, current_value, target_value, owner_agent")
        .eq("workspace_id", ctx.workspaceId)
        .eq("status", "active"),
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

  const ownerGrowthContext =
    ctx.role === "owner" ? await readOwnerGrowthContext(ctx.db, ctx.workspaceId, ctx.userId) : "";
  const contextText = [
    ownerGrowthContext,
    `Live Snapshot: Month revenue = $${(monthRevCents / 100).toFixed(2)}, Replied prospects waiting = ${repliedCount ?? 0}`,
    "",
    "Company Brain:",
    ...(brain ?? []).map((b) => `- [${b.category}] ${b.title}: ${String(b.content).slice(0, 300)}`),
    "",
    "Active Goals:",
    ...(goals ?? []).map(
      (g) =>
        `- ${g.title} (${g.metric}: ${g.current_value}/${g.target_value}, owner: ${g.owner_agent})`,
    ),
    "",
    `Owner Request: ${focusPrompt}`,
  ].join("\n");

  const res = await executeIntelligentTask({
    db: ctx.db,
    workspaceId: ctx.workspaceId,
    userId: ctx.userId,
    agentId: "trinity_ceo",
    taskCategory: "strategic_reasoning",
    routingMode: "premium",
    instructions:
      "You are Trinity CEO, the executive orchestrator of Trinity AI Studio. Give concise, revenue-focused, actionable priorities grounded in the Live Snapshot, Company Brain, and Active Goals.",
    prompt: contextText,
    cacheNamespace: "ceo",
    cacheKey: JSON.stringify(["ceo-v2", ctx.userId, contextText]),
  });

  return {
    briefing: res.text,
    model: res.modelId,
    cacheHit: res.cacheHit,
  };
}

export async function createAgentTask(input: {
  agent: StudioGoalRow["owner_agent"];
  title: string;
}): Promise<{ id: string }> {
  const ctx = await requireWorkspaceMember();
  const { data, error } = await ctx.db
    .from("agent_tasks")
    .insert({
      workspace_id: ctx.workspaceId,
      agent: input.agent,
      title: input.title,
      status: "queued",
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(error?.message ?? "Failed to create agent task");
  return { id: String(data.id) };
}

export async function updateAgentTaskStatus(input: {
  taskId: string;
  status: "queued" | "running" | "completed" | "failed";
  resultSummary?: string | undefined;
}): Promise<{ ok: boolean }> {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner access required");
  const { data: task, error: readError } = await ctx.db
    .from("agent_tasks")
    .select("status")
    .eq("id", input.taskId)
    .eq("workspace_id", ctx.workspaceId)
    .single();
  if (readError || !task) throw new Error("Task unavailable");
  if (task.status === "completed") throw new Error("Task already completed");
  const { data, error } = await ctx.db
    .from("agent_tasks")
    .update({
      status: input.status,
      ...(input.resultSummary ? { result_summary: input.resultSummary } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq("id", input.taskId)
    .eq("workspace_id", ctx.workspaceId)
    .eq("status", task.status)
    .select("id")
    .maybeSingle();
  if (error || !data) throw new Error("Task changed or could not be saved");
  return { ok: true };
}

export async function deleteBrainEntry(entryId: string): Promise<{ ok: boolean }> {
  const ctx = await requireWorkspaceMember();
  const { error } = await ctx.db
    .from("company_brain_entries")
    .delete()
    .eq("id", entryId)
    .eq("workspace_id", ctx.workspaceId);
  if (error) throw new Error(error.message);
  return { ok: true };
}

export async function updateStudioGoalProgress(input: {
  goalId: string;
  currentValue: number;
  status: "active" | "achieved" | "paused" | "archived";
}): Promise<{ ok: boolean }> {
  const ctx = await requireWorkspaceMember();
  const { error } = await ctx.db
    .from("studio_goals")
    .update({
      current_value: input.currentValue,
      status: input.status,
    })
    .eq("id", input.goalId)
    .eq("workspace_id", ctx.workspaceId);
  if (error) throw new Error(error.message);
  return { ok: true };
}

export async function getDailyOperationsReview() {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner access required");
  const { data, error } = await ctx.db
    .from("daily_operations_reviews")
    .select("id,review_day,captured_at,snapshot")
    .eq("workspace_id", ctx.workspaceId)
    .order("review_day", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error("Daily operations review unavailable. Check migration 0015.");
  return data;
}
export async function runDailyOperationsReview() {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner access required");
  const { data, error } = await ctx.db.rpc("run_daily_operations_review", {
    p_workspace: ctx.workspaceId,
    p_actor: ctx.userId,
  });
  if (error || !data)
    throw new Error(
      "Daily review could not be generated. Check workspace timezone and database configuration.",
    );
  return { ok: true };
}

export async function runSpecialistReview(taskId: string) {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner access required");
  const { data, error } = await ctx.db.rpc("run_specialist_review", {
    p_workspace: ctx.workspaceId,
    p_actor: ctx.userId,
    p_task: taskId,
  });
  if (error || !data)
    throw new Error("Review unavailable. Check the task state and migration 0019.");
  return evidenceSchema.parse(data);
}

export async function getReviewSchedule() {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner access required");
  const [schedule, workspace, health] = await Promise.all([
    ctx.db
      .from("workspace_review_schedules")
      .select("enabled,local_hour,last_run_at,last_status,last_attempt_at,last_error_code")
      .eq("workspace_id", ctx.workspaceId)
      .maybeSingle(),
    ctx.db.from("workspaces").select("timezone").eq("id", ctx.workspaceId).single(),
    ctx.db
      .from("review_scheduler_health")
      .select("last_tick_at")
      .eq("singleton", true)
      .maybeSingle(),
  ]);
  if (schedule.error || workspace.error || health.error || !workspace.data)
    throw new Error("Review scheduling unavailable. Check migration 0020.");
  const tick = health.data?.last_tick_at ? String(health.data.last_tick_at) : null;
  return {
    enabled: schedule.data?.enabled === true,
    hour: Number(schedule.data?.local_hour ?? 8),
    timezone: String(workspace.data.timezone),
    lastRunAt: schedule.data?.last_run_at ? String(schedule.data.last_run_at) : null,
    lastAttemptAt: schedule.data?.last_attempt_at ? String(schedule.data.last_attempt_at) : null,
    lastStatus: String(schedule.data?.last_status ?? "never_run"),
    lastErrorCode: schedule.data?.last_error_code ? String(schedule.data.last_error_code) : null,
    workerLastTick: tick,
    workerActive: tick !== null && Date.now() - Date.parse(tick) < 45 * 60 * 1000,
  };
}
export async function saveReviewSchedule(input: { enabled: boolean; hour: number }) {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner access required");
  const { data, error } = await ctx.db.rpc("save_workspace_review_schedule", {
    p_workspace: ctx.workspaceId,
    p_actor: ctx.userId,
    p_enabled: input.enabled,
    p_hour: input.hour,
  });
  if (error || data !== true)
    throw new Error("Schedule not saved. Check the workspace timezone and database configuration.");
  return { ok: true };
}
