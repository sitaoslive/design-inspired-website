import {
  getConsoleAdminClient,
  isMissingTableError,
  requireWorkspaceMember,
} from "@/services/supabase-console.server";

export type FunnelEventType = "planner_visit" | "plan_generated" | "signup" | "plan_switch";

export async function recordFunnelEvent(input: {
  eventType: FunnelEventType;
  userId?: string | undefined;
  planSlug?: string | undefined;
  metadata?: Record<string, unknown> | undefined;
}): Promise<{ recorded: boolean }> {
  try {
    const db = getConsoleAdminClient();
    const { error } = await db.from("funnel_events").insert({
      event_type: input.eventType,
      user_id: input.userId ?? null,
      plan_slug: input.planSlug ?? null,
      metadata: input.metadata ?? {},
    });
    if (error) {
      if (isMissingTableError(error)) return { recorded: false };
      return { recorded: false };
    }
    return { recorded: true };
  } catch {
    return { recorded: false };
  }
}

export interface SaasFunnelSummary {
  plannerVisits: number;
  plansGenerated: number;
  planSwitches: number;
  signupsByPlan: Record<string, number>;
  activeSelectionsByPlan: Record<string, number>;
  setupRequired: boolean;
}

export async function getSaasFunnelSummary(): Promise<SaasFunnelSummary> {
  const ctx = await requireWorkspaceMember();

  const [
    { count: plannerVisits, error: funnelErr },
    { count: plansGenerated },
    { count: planSwitches },
    { data: signupRows },
    { data: selectionRows },
  ] = await Promise.all([
    ctx.db
      .from("funnel_events")
      .select("id", { count: "exact", head: true })
      .eq("event_type", "planner_visit"),
    ctx.db
      .from("funnel_events")
      .select("id", { count: "exact", head: true })
      .eq("event_type", "plan_generated"),
    ctx.db
      .from("funnel_events")
      .select("id", { count: "exact", head: true })
      .eq("event_type", "plan_switch"),
    ctx.db.from("funnel_events").select("plan_slug").eq("event_type", "signup"),
    ctx.db.from("plan_selections").select("plan_slug"),
  ]);

  if (funnelErr && isMissingTableError(funnelErr)) {
    const activeSelectionsByPlan: Record<string, number> = { spark: 0, director: 0, studio: 0 };
    for (const row of selectionRows ?? []) {
      const slug = typeof row.plan_slug === "string" ? row.plan_slug : "other";
      activeSelectionsByPlan[slug] = (activeSelectionsByPlan[slug] ?? 0) + 1;
    }
    return {
      plannerVisits: 0,
      plansGenerated: 0,
      planSwitches: 0,
      signupsByPlan: { spark: 0, director: 0, studio: 0 },
      activeSelectionsByPlan,
      setupRequired: true,
    };
  }

  const signupsByPlan: Record<string, number> = { spark: 0, director: 0, studio: 0 };
  for (const row of signupRows ?? []) {
    const slug = typeof row.plan_slug === "string" ? row.plan_slug : "unselected";
    signupsByPlan[slug] = (signupsByPlan[slug] ?? 0) + 1;
  }

  const activeSelectionsByPlan: Record<string, number> = { spark: 0, director: 0, studio: 0 };
  for (const row of selectionRows ?? []) {
    const slug = typeof row.plan_slug === "string" ? row.plan_slug : "other";
    activeSelectionsByPlan[slug] = (activeSelectionsByPlan[slug] ?? 0) + 1;
  }

  return {
    plannerVisits: plannerVisits ?? 0,
    plansGenerated: plansGenerated ?? 0,
    planSwitches: planSwitches ?? 0,
    signupsByPlan,
    activeSelectionsByPlan,
    setupRequired: false,
  };
}
