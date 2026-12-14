import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireWorkspaceMember } from "@/services/supabase-console.server";

async function owner() {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner access required");
  return ctx;
}

export const getOwnerRevenuePilotFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await owner();
  const [settings, offers, runs] = await Promise.all([
    ctx.db.from("owner_revenue_pilots").select("enabled,offer_code,batch_limit,last_attempt_at,last_status").eq("workspace_id", ctx.workspaceId).maybeSingle(),
    ctx.db.from("offers").select("code,name,price_usd_cents,estimated_internal_cost_cents").eq("active", true).order("name"),
    ctx.db.from("owner_revenue_pilot_runs").select("id,offer_code,started_at,status,result").eq("workspace_id", ctx.workspaceId).order("started_at", { ascending: false }).limit(5),
  ]);
  if (settings.error || offers.error || runs.error) throw new Error("Revenue pilot requires migration 0053.");
  return {
    enabled: settings.data?.enabled === true,
    offerCode: String(settings.data?.offer_code ?? ""),
    limit: Number(settings.data?.batch_limit ?? 3),
    lastStatus: String(settings.data?.last_status ?? "never_run"),
    lastAt: typeof settings.data?.last_attempt_at === "string" ? settings.data.last_attempt_at : null,
    schedulerEnabled: process.env["TRINITY_ENABLE_OWNER_REVENUE_PILOT"] === "true",
    offers: (offers.data ?? []).filter((o) => typeof o.estimated_internal_cost_cents === "number" && o.estimated_internal_cost_cents >= 0 && o.price_usd_cents > o.estimated_internal_cost_cents).map((o) => ({
      code: String(o.code), name: String(o.name), price: Number(o.price_usd_cents), cost: Number(o.estimated_internal_cost_cents),
    })),
    runs: (runs.data ?? []).map((r) => ({
      id: String(r.id), offer: String(r.offer_code), at: String(r.started_at), status: String(r.status),
      demos: Number(r.result?.demosQueued ?? 0), drafts: Number(r.result?.draftsPrepared ?? 0), reviews: Number(r.result?.specialistReviews ?? 0), delivery: Number(r.result?.deliveryPrepared ?? 0), failedDelivery: Number(r.result?.deliveryFailed ?? 0),
      collected: typeof r.result?.snapshot?.collectedCents === "number" ? r.result.snapshot.collectedCents : null,
      target: typeof r.result?.snapshot?.targetCents === "number" ? r.result.snapshot.targetCents : null,
      gap: typeof r.result?.snapshot?.gapCents === "number" ? r.result.snapshot.gapCents : null,
      error: typeof r.result?.errorCode === "string" ? r.result.errorCode : null,
    })),
  };
});

export const saveOwnerRevenuePilotFn = createServerFn({ method: "POST" })
  .inputValidator(z.object({ enabled: z.boolean(), offerCode: z.string().trim().min(1).max(120), limit: z.number().int().min(1).max(5) }))
  .handler(async ({ data }) => {
    const ctx = await owner();
    const r = await ctx.db.rpc("save_owner_revenue_pilot", { p_workspace: ctx.workspaceId, p_actor: ctx.userId, p_enabled: data.enabled, p_offer: data.offerCode, p_limit: data.limit });
    if (r.error || r.data !== true) throw new Error("Pilot settings could not be confirmed. Choose an active offer with recorded positive estimated margin.");
    return { ok: true };
  });

export const runOwnerRevenuePilotFn = createServerFn({ method: "POST" }).handler(async () => {
  const ctx = await owner();
  const r = await ctx.db.rpc("run_owner_revenue_pilot", { p_workspace: ctx.workspaceId, p_actor: ctx.userId });
  if (r.error || !r.data) throw new Error("Pilot run not confirmed. Check history before retrying.");
  return { status: String(r.data.status) };
});
