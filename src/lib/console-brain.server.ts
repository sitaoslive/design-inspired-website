import {
  isMissingTableError,
  requireWorkspaceMember,
} from "@/services/supabase-console.server";
import { runRoutedTextTask } from "@/services/model-router.server";
import { getIntegrationsHealth, type AdapterHealth } from "@/services/external-adapters.server";
import type { CompanyBrainRow, StudioGoalRow } from "@/lib/console-types";

export async function getBrainAndGoalsData(): Promise<{
  brainEntries: CompanyBrainRow[];
  goals: StudioGoalRow[];
  integrations: AdapterHealth[];
  modelCostThisMonthCents: number;
  cacheHitRatePct: number;
}> {
  const ctx = await requireWorkspaceMember();
  const integrations = getIntegrationsHealth();

  const [{ data: brain, error }, { data: goals }, { data: usage }] = await Promise.all([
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
      .from("model_usage_logs")
      .select("estimated_cost_usd_cents, cache_hit")
      .eq("workspace_id", ctx.workspaceId)
      .limit(500),
  ]);

  if (error) {
    if (isMissingTableError(error)) {
      return {
        brainEntries: [],
        goals: [],
        integrations,
        modelCostThisMonthCents: 0,
        cacheHitRatePct: 0,
      };
    }
    throw new Error(error.message);
  }

  let totalCost = 0;
  let hits = 0;
  const usageRows = usage ?? [];
  for (const u of usageRows) {
    totalCost += Number(u.estimated_cost_usd_cents ?? 0);
    if (u.cache_hit === true) hits += 1;
  }

  return {
    brainEntries: (brain ?? []).filter((b): b is CompanyBrainRow => Boolean(b && typeof b.id === "string")),
    goals: (goals ?? []).filter((g): g is StudioGoalRow => Boolean(g && typeof g.id === "string")),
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
  const [{ data: brain }, { data: goals }] = await Promise.all([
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
  ]);

  const contextText = [
    "Company Brain:",
    ...(brain ?? []).map((b) => `- [${b.category}] ${b.title}: ${String(b.content).slice(0, 300)}`),
    "",
    "Active Goals:",
    ...(goals ?? []).map(
      (g) => `- ${g.title} (${g.metric}: ${g.current_value}/${g.target_value}, owner: ${g.owner_agent})`,
    ),
    "",
    `Owner Request: ${focusPrompt}`,
  ].join("\n");

  const res = await runRoutedTextTask({
    db: ctx.db,
    workspaceId: ctx.workspaceId,
    taskKind: "ceo_strategy",
    tier: "balanced",
    instructions:
      "You are Trinity CEO, the executive orchestrator of Trinity AI Studio. Give concise, revenue-focused, actionable priorities grounded in the Company Brain and Active Goals.",
    prompt: contextText,
    cacheKey: `ceo:${ctx.workspaceId}:${focusPrompt.trim().toLowerCase()}`,
  });

  return {
    briefing: res.text,
    model: res.model,
    cacheHit: res.cacheHit,
  };
}
