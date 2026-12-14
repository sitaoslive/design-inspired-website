import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { GROWTH_PILOTS, growthNextAction } from "@/domain/trinity-growth";
import { requireWorkspaceMember } from "@/services/supabase-console.server";
import { requirePlatformOwner, saveAdminOffer } from "./admin-settings.server";
import { getHqBinding, readGrowthOffers, readPilotMetrics } from "@/services/trinity-growth.server";
import { readCampaignMetrics } from "@/services/campaign-metrics.server";
import { readMuseBusinessSnapshot } from "@/services/muse-business.server";
import { getIntegrationsHealth } from "@/services/external-adapters.server";
import {
  CHECKABLE_CONNECTIONS,
  checkGrowthConnection,
} from "@/services/trinity-connection-check.server";
import { checkRateLimitEdge } from "./rate-limit.server";

export const getTrinityGrowthFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner")
    return {
      binding: "not_platform_owner" as const,
      offers: [],
      pilots: [],
      nextAction: "",
      connections: [],
      campaigns: [],
    };
  const binding = await getHqBinding(ctx.db, ctx.workspaceId, ctx.userId);
  if (binding !== "bound")
    return { binding, offers: [], pilots: [], nextAction: "", connections: [], campaigns: [] };
  const [offers, snapshot, metrics, campaigns] = await Promise.all([
    readGrowthOffers(ctx.db),
    readMuseBusinessSnapshot(ctx.db, ctx.workspaceId, ctx.userId),
    readPilotMetrics(ctx.db, ctx.workspaceId, ctx.userId),
    readCampaignMetrics(ctx.db, ctx.workspaceId, ctx.userId),
  ]);
  return {
    binding,
    offers,
    campaigns,
    pilots: GROWTH_PILOTS.map((pilot) => ({
      ...pilot,
      exists: offers.some((offer) => offer.code === pilot.code),
      metrics: metrics.find((row) => row.code === pilot.code) ?? null,
    })),
    nextAction: growthNextAction({
      ...snapshot,
      configuredOffers: offers.filter((offer) => offer.readiness.configurationComplete).length,
    }),
    connections: getIntegrationsHealth().filter((item) =>
      ["neokens", "stripe", "ghl", "n8n", "apify"].includes(item.provider),
    ),
  };
});

export const bindTrinityHqFn = createServerFn({ method: "POST" }).handler(async () => {
  const ctx = await requirePlatformOwner();
  const { data, error } = await ctx.db.rpc("bind_trinity_hq", {
    p_workspace: ctx.workspaceId,
    p_actor: ctx.userId,
  });
  if (error || data !== true)
    throw new Error("HQ binding not confirmed. Check the selected workspace and migration 0055.");
  return { bound: true };
});

export const stageGrowthPilotFn = createServerFn({ method: "POST" })
  .inputValidator((input) => z.object({ code: z.string().min(1).max(60) }).parse(input))
  .handler(async ({ data }) => {
    const ctx = await requirePlatformOwner();
    if ((await getHqBinding(ctx.db, ctx.workspaceId, ctx.userId)) !== "bound")
      throw new Error("Select your private Trinity HQ workspace first.");
    const pilot = GROWTH_PILOTS.find((p) => p.code === data.code);
    if (!pilot) throw new Error("Unknown pilot product");
    const { data: existing, error } = await ctx.db
      .from("offers")
      .select("code")
      .eq("code", pilot.code)
      .maybeSingle();
    if (error) throw new Error("Could not verify existing catalogue entry");
    if (existing) return { created: false };
    // No cost, Stripe mapping or activation is inferred. Existing offers are never overwritten.
    await saveAdminOffer({
      revision: 0,
      code: pilot.code,
      name: pilot.name,
      segment: pilot.segment,
      priceCents: pilot.priceCents,
      costCents: null,
      billing: "one_time",
      deliveryDays: null,
      revisions: 0,
      stripePriceId: "",
      active: false,
      create: true,
      description: pilot.outcome,
      deliverables: [pilot.deliverable],
      intakeRequirements: [
        "Business website or approved business description",
        "Audience, offer, goal and preferred language",
      ],
      workflow: [
        {
          title: "Confirm pilot brief",
          role: "strategy",
          minutes: 10,
          instructions: "Verify scope and approved inputs; record missing information.",
          deliverable: null,
        },
        {
          title: "Prepare personalized draft",
          role: "production",
          minutes: 20,
          instructions:
            "Use approved business context and draft the agreed material; do not publish.",
          deliverable: pilot.deliverable,
        },
        {
          title: "Review and deliver",
          role: "quality",
          minutes: 10,
          instructions:
            "Review accuracy, specificity, brand fit and recorded delivery cost before owner release.",
          deliverable: pilot.deliverable,
        },
      ],
    });
    return { created: true };
  });

export const checkTrinityGrowthConnectionFn = createServerFn({ method: "POST" })
  .inputValidator((input) => z.object({ provider: z.enum(CHECKABLE_CONNECTIONS) }).parse(input))
  .handler(async ({ data }) => {
    const ctx = await requirePlatformOwner();
    if ((await getHqBinding(ctx.db, ctx.workspaceId, ctx.userId)) !== "bound")
      throw new Error("Select your private Trinity HQ workspace first.");
    const limit = await checkRateLimitEdge(
      ctx.db,
      "hq-connection:" + ctx.workspaceId + ":" + data.provider,
      3,
    );
    if (!limit.allowed) throw new Error("Connection check limit reached. Try again in a minute.");
    return {
      provider: data.provider,
      ...(await checkGrowthConnection(data.provider, ctx.workspaceId)),
    };
  });
