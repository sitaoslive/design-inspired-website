export function projectReference(raw: string | undefined): string | null {
  try {
    const url = new URL(raw ?? "");
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    )
      return null;
    return /^([a-z0-9]+)\.supabase\.co$/.exec(url.hostname)?.[1] ?? null;
  } catch {
    return null;
  }
}

export function verifyDeploymentTarget(
  expected: string | undefined,
  server: string | undefined,
  client: string | undefined,
) {
  const serverRef = projectReference(server);
  const clientRef = projectReference(client);
  return {
    serverRef,
    clientRef,
    expectedRef: expected && /^[a-z0-9]+$/.test(expected) ? expected : null,
    ok: Boolean(expected && serverRef === expected && clientRef === expected),
  };
}

export const REQUIRED_RUNTIME_TABLES = [
  "workspaces",
  "nexus_task_graphs",
  "nexus_task_nodes",
  "ai_model_registry",
  "budget_reservations",
  "trinity_hq_binding",
  "trinity_inbound_sales",
  "trinity_sprint_orders",
  "trinity_social_posts",
  "trinity_instagram_insights",
  "trinity_inference_attempts",
  "trinity_channel_inbox",
  "trinity_hosted_agents",
  "trinity_memory_vectors",
  "trinity_content_plans",
  "trinity_reply_rules",
  "trinity_runtime_health",
  "trinity_agent_knowledge_revisions",
  "trinity_client_products",
  "trinity_n8n_budget_policies",
  "trinity_n8n_budget_holds",
  "trinity_n8n_cost_settlements",
] as const;

export function workerTickCompleted(result: PromiseSettledResult<unknown> | undefined): boolean {
  if (result?.status !== "fulfilled") return false;
  const value = result.value;
  if (typeof value !== "object" || value === null) return true;
  if ("pollFailed" in value && value.pollFailed === true) return false;
  if ("delivered" in value && value.delivered === false) return false;
  if (
    "reason" in value &&
    ["partial_or_unavailable", "configuration_required"].includes(String(value.reason))
  )
    return false;
  if ("status" in value && value.status === "review") return false;
  if ("drafted" in value && value.drafted === false) return false;
  if ("ready" in value && value.ready === false) return false;
  return true;
}

export function isDedicatedHqWorkspace(boundId: unknown, rows: unknown): boolean {
  if (typeof boundId !== "string" || !boundId || !Array.isArray(rows) || rows.length !== 1)
    return false;
  const row: unknown = rows[0];
  return typeof row === "object" && row !== null && "id" in row && row.id === boundId;
}

export function hqWorkerEnabled(role: string | undefined, enabled: string | undefined): boolean {
  return role === "hq" && enabled === "true";
}
