import type { SupabaseClient } from "@supabase/supabase-js";

export async function reserveSocialMediaSpend(db: SupabaseClient, cents: number) {
  const workspace = process.env["TRINITY_SOCIAL_BILLING_WORKSPACE_ID"];
  if (!workspace || !Number.isSafeInteger(cents) || cents < 1 || cents > 100000)
    throw new Error("Configure a valid social media cost ceiling and billing workspace");
  const { data, error } = await db.rpc("reserve_nexus_budget", {
    p_workspace: workspace,
    p_graph: null,
    p_cents: cents,
  });
  if (error || data?.reserved !== true || typeof data.reservationId !== "string")
    throw new Error("Social production budget unavailable or exhausted");
  return { workspace, id: String(data.reservationId), cents };
}

export async function accountSocialMediaSpend(
  db: SupabaseClient,
  reservation: Awaited<ReturnType<typeof reserveSocialMediaSpend>>,
  input: {
    jobId: string;
    userId: string;
    model: string;
    provider?: "fal_ai" | "neokens";
    inputTokens?: number;
    outputTokens?: number;
    cachedTokens?: number;
  },
) {
  // Record the configured maximum, not an invented actual provider invoice.
  const log = await db.from("ai_execution_logs").insert({
    request_id: input.jobId,
    workspace_id: reservation.workspace,
    user_id: input.userId,
    agent_id: "social_media_producer",
    task_category: "creative_direction",
    routing_mode: "premium",
    provider: input.provider ?? "fal_ai",
    input_tokens: input.inputTokens ?? 0,
    output_tokens: input.outputTokens ?? 0,
    cached_tokens: input.cachedTokens ?? 0,
    model_id: input.model,
    estimated_cost_usd_cents: reservation.cents,
    actual_cost_usd_cents: null,
    status: "succeeded",
    cache_hit: false,
  });
  if (log.error)
    throw new Error("Media cost accounting requires reconciliation; reservation retained");
  const { data, error } = await db
    .from("budget_reservations")
    .update({ status: "reconciled", actual_cents: reservation.cents })
    .eq("id", reservation.id)
    .eq("workspace_id", reservation.workspace)
    .eq("status", "reserved")
    .select("id")
    .maybeSingle();
  if (error || !data) throw new Error("Media cost settlement requires reconciliation");
}

export function configuredSocialMediaCost(kind: "image" | "video", seconds = 1) {
  const raw =
    kind === "image"
      ? process.env["TRINITY_SOCIAL_IMAGE_COST_CENTS"]
      : process.env["TRINITY_SOCIAL_VIDEO_COST_CENTS_PER_SECOND"];
  const rate = Number(raw);
  if (!raw || !Number.isFinite(rate) || rate <= 0 || !Number.isSafeInteger(seconds) || seconds < 1)
    throw new Error("Administrator must configure current provider cost ceiling");
  return Math.ceil(rate * seconds);
}
