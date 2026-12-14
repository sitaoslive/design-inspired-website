import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { readCampaignMetrics } from "./campaign-metrics.server";
import { readInstagramSnapshot } from "./instagram-insights.server";
import { assessOfferReadiness, GROWTH_PILOTS, TRINITY_HQ_PLAYBOOK } from "@/domain/trinity-growth";

export async function getHqBinding(db: SupabaseClient, workspaceId: string, userId: string) {
  if (!process.env["TRINITY_PLATFORM_OWNER_USER_ID"]) return "owner_setup_required" as const;
  if (process.env["TRINITY_PLATFORM_OWNER_USER_ID"] !== userId)
    return "not_platform_owner" as const;
  const { data, error } = await db
    .from("trinity_hq_binding")
    .select("workspace_id")
    .eq("owner_user_id", userId)
    .maybeSingle();
  if (error) throw new Error("Trinity HQ setup unavailable. Apply migration 0055.");
  if (!data) return "unbound" as const;
  return data.workspace_id === workspaceId ? ("bound" as const) : ("different_workspace" as const);
}

export async function readGrowthOffers(db: SupabaseClient) {
  // The platform-owned offer catalogue is intentionally global, not customer knowledge.
  const { data, error } = await db
    .from("offers")
    .select(
      "code,name,active,segment,price_usd_cents,estimated_internal_cost_cents,billing,stripe_price_id,service_description,included_deliverables,production_workflow",
    )
    .order("active", { ascending: false })
    .order("name")
    .limit(100);
  if (error) throw new Error("Commercial catalogue unavailable");
  return (data ?? []).map((row) => {
    const offer = {
      code: String(row.code),
      name: String(row.name),
      active: row.active === true,
      segment: String(row.segment),
      priceCents: Number(row.price_usd_cents),
      costCents:
        row.estimated_internal_cost_cents == null
          ? null
          : Number(row.estimated_internal_cost_cents),
      billing: String(row.billing),
      mappedPrice:
        typeof row.stripe_price_id === "string" && row.stripe_price_id.startsWith("price_"),
      description: String(row.service_description ?? "").slice(0, 500),
      deliverables: Array.isArray(row.included_deliverables)
        ? row.included_deliverables.map(String).slice(0, 10)
        : [],
      workflowSteps: Array.isArray(row.production_workflow) ? row.production_workflow.length : 0,
    };
    return {
      ...offer,
      readiness: assessOfferReadiness({ ...offer, deliverables: offer.deliverables.length }),
    };
  });
}

const offerMetricsSchema = z.array(
  z.object({
    code: z.string(),
    paymentCount: z.number().int().nonnegative(),
    netCollectedCents: z.number().int().nonnegative(),
    refundCents: z.number().int().nonnegative(),
    projectCount: z.number().int().nonnegative(),
    deliveredProjects: z.number().int().nonnegative(),
    openProjects: z.number().int().nonnegative(),
  }),
);

export async function readPilotMetrics(db: SupabaseClient, workspaceId: string, userId: string) {
  const { data, error } = await db.rpc("get_trinity_hq_offer_metrics", {
    p_workspace: workspaceId,
    p_actor: userId,
    p_codes: GROWTH_PILOTS.map((pilot) => pilot.code),
  });
  if (error) throw new Error("Recorded pilot results unavailable. Apply migration 0056.");
  return offerMetricsSchema.parse(data);
}

// Invoked only from owner-authenticated executive surfaces. The selected workspace,
// not a user-supplied company name, determines whether private HQ context is included.
export async function readOwnerGrowthContext(
  db: SupabaseClient,
  workspaceId: string,
  userId: string,
) {
  if ((await getHqBinding(db, workspaceId, userId)) !== "bound") return "";
  const [offers, metrics, campaigns, instagram] = await Promise.all([
    readGrowthOffers(db),
    readPilotMetrics(db, workspaceId, userId),
    readCampaignMetrics(db, workspaceId, userId),
    readInstagramSnapshot(db, workspaceId).catch(() => ({
      configured: false,
      snapshot: null,
      accountChanged: false,
    })),
  ]);
  const active = offers.filter((offer) => offer.active).slice(0, 20);
  return [
    "TRINITY HQ operating playbook:",
    TRINITY_HQ_PLAYBOOK,
    "Recorded active offers (configuration only; no live checkout or delivery certification):",
    JSON.stringify(
      active.map(
        ({
          code,
          name,
          priceCents,
          costCents,
          billing,
          segment,
          description,
          deliverables,
          readiness,
        }) => ({
          code,
          name,
          priceCents,
          costCents,
          billing,
          segment,
          description,
          deliverables,
          readiness,
        }),
      ),
    ).slice(0, 7000),
    "Recorded lifetime pilot payment/project aggregates, not causal attribution or profit:",
    JSON.stringify(metrics),
    "Recorded campaign attribution (user-supplied tags, explicitly linked service deals, excludes test sprint payments; not causal ROI):",
    JSON.stringify(campaigns).slice(0, 3000),
    "Instagram account evidence from last successful Windsor reads. Check retrieval dates and error flags; never infer missing metrics or causal ROI:",
    JSON.stringify(instagram).slice(0, 3000),
    "Unapproved product hypotheses. Never quote these proposed prices; only use active, tested catalogue terms:",
    JSON.stringify(
      GROWTH_PILOTS.map(({ code, name, priceCents, outcome, upsell }) => ({
        code,
        name,
        priceCents,
        outcome,
        upsell,
      })),
    ),
  ].join("\n");
}
