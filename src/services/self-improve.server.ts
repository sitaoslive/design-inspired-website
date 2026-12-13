import type { SupabaseClient } from "@supabase/supabase-js";

export interface OptimisationProposal {
  id: string;
  category: "model_routing" | "caching" | "reliability" | "budget";
  title: string;
  evidence: string;
  recommendation: string;
}

/**
 * Analyses measured execution logs to propose controlled, non-destructive optimisations.
 * Never modifies security policies, permissions, or spending authority automatically.
 */
export async function generateOptimisationProposals(
  db: SupabaseClient,
  workspaceId: string,
): Promise<OptimisationProposal[]> {
  const { data: logs } = await db
    .from("ai_execution_logs")
    .select("task_category, model_id, status, cache_hit, latency_ms, estimated_cost_usd_cents")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false })
    .limit(200);

  const rows = logs ?? [];
  if (rows.length === 0) {
    return [
      {
        id: "baseline",
        category: "caching",
        title: "Enable Neokens & Run Initial Tasks",
        evidence: "0 execution logs recorded yet.",
        recommendation:
          "Connect Neokens V2 in /console/models and run initial tasks so Trinity can benchmark latency, cache hits, and cost per task.",
      },
    ];
  }

  const proposals: OptimisationProposal[] = [];
  let cacheHits = 0;
  let fallbacks = 0;
  let slowCalls = 0;

  for (const r of rows) {
    if (r.cache_hit === true) cacheHits += 1;
    if (r.status === "fallback_succeeded" || r.status === "failed") fallbacks += 1;
    if (Number(r.latency_ms ?? 0) > 8000) slowCalls += 1;
  }

  const hitRate = Math.round((cacheHits / rows.length) * 100);
  if (hitRate < 20) {
    proposals.push({
      id: "low_cache_hit",
      category: "caching",
      title: "Increase Cache Reuse for Repeated Research & Briefs",
      evidence: `Cache hit rate is ${hitRate}% across ${rows.length} recent calls.`,
      recommendation:
        "Ensure repeated Company Brain briefings and prospect research use stable cacheKeys and 24h research TTLs.",
    });
  }

  if (fallbacks > 0) {
    proposals.push({
      id: "provider_fallbacks",
      category: "reliability",
      title: "Review Primary Model Availability",
      evidence: `${fallbacks} of ${rows.length} recent calls triggered fallback or failure.`,
      recommendation:
        "Inspect Provider Health and consider designating a faster backup model in Model Library.",
    });
  }

  if (slowCalls > 3) {
    proposals.push({
      id: "latency_routing",
      category: "model_routing",
      title: "Downgrade Routine Classification to Tier 1 Economy",
      evidence: `${slowCalls} calls exceeded 8,000ms latency.`,
      recommendation:
        "Assign Executive Assistant and Production Manager agents to ECONOMY mode in Agent Assignments.",
    });
  }

  return proposals;
}
