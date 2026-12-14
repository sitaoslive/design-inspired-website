import type { SupabaseClient } from "@supabase/supabase-js";
import { requireWorkspaceMember } from "@/services/supabase-console.server";
import {
  instagramConfiguration,
  executeInstagramCommand,
  captureInstagramObservation,
} from "@/services/instagram-platform.server";
import {
  approvedMediaUrl,
  initialInstagramState,
  instagramPlanSchema,
  instagramStateSchema,
  stableInstagramJobId,
  type InstagramState,
} from "@/domain/instagram-publication";
import { validateSocialPackage } from "@/domain/social-production";

const STUDIO = "Instagram Publisher";
const observations = [24, 72, 168] as const;
const iso = (ms: number) => new Date(ms).toISOString();
const NEVER = "9999-12-31T00:00:00.000Z";

async function ownerContext() {
  const ctx = await requireWorkspaceMember();
  const cfg = instagramConfiguration();
  if (ctx.role !== "owner" || ctx.userId !== cfg.owner || ctx.workspaceId !== cfg.workspace)
    throw new Error("Designated TRINITY owner access required");
  return { ...ctx, cfg };
}

async function approvedAsset(
  db: SupabaseClient,
  userId: string,
  assetId: string,
  revision: number,
) {
  const { data: asset, error } = await db
    .from("studio_assets")
    .select("id,job_id,title,content_text,review_status,review_revision")
    .eq("user_id", userId)
    .eq("id", assetId)
    .eq("studio", "Social Studio")
    .maybeSingle();
  if (error || !asset || asset.review_status !== "approved" || asset.review_revision !== revision)
    throw new Error("Current social specification is not approved");
  const [original, review] = await Promise.all([
    db
      .from("studio_jobs")
      .select("output_text,status")
      .eq("user_id", userId)
      .eq("id", asset.job_id)
      .maybeSingle(),
    db
      .from("studio_asset_review_history")
      .select("review_status")
      .eq("user_id", userId)
      .eq("asset_id", assetId)
      .eq("revision", revision)
      .maybeSingle(),
  ]);
  if (
    original.error ||
    review.error ||
    original.data?.status !== "succeeded" ||
    original.data.output_text !== asset.content_text ||
    review.data?.review_status !== "approved"
  )
    throw new Error("Original approval evidence unavailable");
  const validated = validateSocialPackage(String(asset.content_text ?? ""), "");
  if (!validated.passed || !validated.data)
    throw new Error("Approved social specification failed validation");
  return validated.data;
}

export async function queueInstagramPublication(input: {
  assetId: string;
  revision: number;
  assetIndex: number;
  mediaUrls: string[];
  caption: string;
  scheduledAt: string;
  confirmedFinalMedia: true;
}) {
  const ctx = await ownerContext();
  if (!ctx.cfg.enabled) throw new Error("Instagram publishing is disabled");
  const approved = await approvedAsset(ctx.db, ctx.userId, input.assetId, input.revision);
  const asset = approved.assets[input.assetIndex];
  if (!asset || (asset.format !== "instagram_carousel" && asset.format !== "instagram_reel"))
    throw new Error("Select an Instagram Reel or carousel");
  if (input.mediaUrls.length !== (asset.format === "instagram_carousel" ? asset.slides.length : 1))
    throw new Error("Provide one final hosted file per carousel slide or one final Reel");
  const now = Date.now(),
    due = Date.parse(input.scheduledAt);
  if (!Number.isFinite(due) || due < now - 60000 || due > now + 30 * 86400000)
    throw new Error("Schedule within the next 30 days");
  const plan = instagramPlanSchema.parse({
    assetId: input.assetId,
    revision: input.revision,
    assetIndex: input.assetIndex,
    accountId: ctx.cfg.account,
    format: asset.format,
    concept: asset.concept,
    hook: asset.hooks[asset.selectedHook]?.onScreen,
    objective: asset.funnel,
    caption: input.caption,
    mediaUrls: input.mediaUrls.map((u) => approvedMediaUrl(u, ctx.cfg.hosts)),
    altTexts: asset.format === "instagram_carousel" ? asset.slides.map((s) => s.altText) : [],
    scheduledAt: iso(due),
    approvedAt: iso(now),
  });
  if (new Set(plan.mediaUrls).size !== plan.mediaUrls.length)
    throw new Error("Duplicate final media URLs");
  const id = await stableInstagramJobId(ctx.userId, plan.assetId, plan.revision, plan.assetIndex);
  const { error: insertError } = await ctx.db.from("studio_jobs").insert({
    id,
    user_id: ctx.userId,
    studio: STUDIO,
    provider: "meta_instagram",
    model: "instagram_graph",
    prompt: JSON.stringify(plan),
    output_text: JSON.stringify(initialInstagramState(plan)),
    estimated_credits: 0,
    status: "queued",
    updated_at: iso(Math.max(now, due)),
  });
  if (insertError && insertError.code !== "23505") throw new Error("Could not persist publication");
  return { id, existing: insertError?.code === "23505" };
}

export async function listInstagramPublications() {
  const ctx = await ownerContext();
  const { data, error } = await ctx.db
    .from("studio_jobs")
    .select("id,status,prompt,output_text,error")
    .eq("user_id", ctx.userId)
    .eq("studio", STUDIO)
    .order("created_at", { ascending: false })
    .limit(30);
  if (error) throw new Error("Publication history unavailable");
  const { data: assets, error: assetError } = await ctx.db
    .from("studio_assets")
    .select("id,title,review_revision,content_text")
    .eq("user_id", ctx.userId)
    .eq("studio", "Social Studio")
    .eq("review_status", "approved")
    .order("created_at", { ascending: false })
    .limit(25);
  if (assetError) throw new Error("Approved creative library unavailable");
  const candidates = (assets ?? []).flatMap((row) => {
    const validated = validateSocialPackage(String(row.content_text ?? ""), "");
    return (validated.passed ? (validated.data?.assets ?? []) : []).flatMap((asset, index) => {
      if (asset.format !== "instagram_reel" && asset.format !== "instagram_carousel") return [];
      return [
        {
          assetId: String(row.id),
          revision: Number(row.review_revision),
          assetIndex: index,
          title: asset.title,
          format: asset.format,
          caption: asset.caption,
          fileCount: asset.format === "instagram_carousel" ? asset.slides.length : 1,
        },
      ];
    });
  });
  return {
    enabled: ctx.cfg.enabled,
    candidates,
    items: (data ?? []).flatMap((row) => {
      try {
        const p = instagramPlanSchema.parse(JSON.parse(String(row.prompt))),
          s = instagramStateSchema.parse(JSON.parse(String(row.output_text)));
        return [
          {
            id: String(row.id),
            status: String(row.status),
            format: p.format,
            concept: p.concept,
            scheduledAt: p.scheduledAt,
            phase: s.phase,
            mediaId: s.mediaId,
            error: typeof row.error === "string" ? row.error : null,
            observations: s.observations,
          },
        ];
      } catch {
        return [];
      }
    }),
  };
}

export async function cancelInstagramPublication(id: string) {
  const ctx = await ownerContext();
  const { data, error } = await ctx.db
    .from("studio_jobs")
    .update({
      status: "failed",
      error: "Cancelled by owner; any existing containers were not replayed",
      updated_at: iso(Date.now()),
    })
    .eq("id", id)
    .eq("user_id", ctx.userId)
    .eq("studio", STUDIO)
    .eq("status", "queued")
    .select("id")
    .maybeSingle();
  if (error || !data)
    throw new Error(
      "Publication is not queued; an in-flight or completed action cannot be cancelled here",
    );
  return { ok: true };
}

async function persist(
  db: SupabaseClient,
  owner: string,
  id: string,
  state: InstagramState,
  nextStatus: string,
  due: string,
) {
  const { data, error } = await db
    .from("studio_jobs")
    .update({
      output_text: JSON.stringify(state),
      status: nextStatus,
      updated_at: due,
      error: null,
    })
    .eq("id", id)
    .eq("user_id", owner)
    .eq("studio", STUDIO)
    .eq("status", "running")
    .select("id")
    .maybeSingle();
  if (error || !data) throw new Error("Publication state requires reconciliation");
}

/** At most one external side effect per claim. A crashed or uncertain write is never replayed. */
async function publishOne(db: SupabaseClient, owner: string) {
  const now = iso(Date.now());
  const { data: row, error } = await db
    .from("studio_jobs")
    .select("id,prompt,output_text")
    .eq("user_id", owner)
    .eq("studio", STUDIO)
    .eq("status", "queued")
    .lte("updated_at", now)
    .order("updated_at")
    .limit(1)
    .maybeSingle();
  if (error) throw new Error("Publication queue unavailable");
  if (!row) return false;
  const { data: claimed, error: claimError } = await db
    .from("studio_jobs")
    .update({ status: "running", updated_at: now })
    .eq("id", row.id)
    .eq("user_id", owner)
    .eq("studio", STUDIO)
    .eq("status", "queued")
    .eq("output_text", row.output_text)
    .select("id")
    .maybeSingle();
  if (claimError) throw new Error("Publication claim unavailable");
  if (!claimed) return false;
  try {
    const plan = instagramPlanSchema.parse(JSON.parse(String(row.prompt)));
    const state = instagramStateSchema.parse(JSON.parse(String(row.output_text)));
    const cfg = instagramConfiguration();
    if (plan.accountId !== cfg.account || Date.now() - Date.parse(plan.scheduledAt) > 12 * 3600000)
      throw new Error("Publication stale or account changed");
    await approvedAsset(db, owner, plan.assetId, plan.revision);
    for (const url of plan.mediaUrls) approvedMediaUrl(url, cfg.hosts);
    const next = await executeInstagramCommand(plan, state);
    const due =
      next.phase === "published"
        ? iso(Date.parse(next.publishedAt!) + 24 * 3600000)
        : iso(Date.now() + (next.polls > 0 ? 5 * 60000 : 0));
    await persist(
      db,
      owner,
      String(row.id),
      next,
      next.phase === "published" ? "succeeded" : "queued",
      due,
    );
  } catch {
    // This includes an ambiguous publish response. Preserve the container ID and stop.
    await db
      .from("studio_jobs")
      .update({
        status: "failed",
        error:
          "Stopped: approval, provider or persistence outcome requires manual reconciliation. Never replay this publication automatically.",
        updated_at: iso(Date.now()),
      })
      .eq("id", row.id)
      .eq("user_id", owner)
      .eq("studio", STUDIO)
      .eq("status", "running");
  }
  return true;
}

async function observeOne(db: SupabaseClient, owner: string) {
  const { data: row, error } = await db
    .from("studio_jobs")
    .select("id,prompt,output_text")
    .eq("user_id", owner)
    .eq("studio", STUDIO)
    .eq("status", "succeeded")
    .lte("updated_at", iso(Date.now()))
    .order("updated_at")
    .limit(1)
    .maybeSingle();
  if (error) throw new Error("Instagram insight queue unavailable");
  if (!row) return false;
  const state = instagramStateSchema.parse(JSON.parse(String(row.output_text)));
  const plan = instagramPlanSchema.parse(JSON.parse(String(row.prompt)));
  if (
    plan.accountId !== instagramConfiguration().account ||
    state.phase !== "published" ||
    !state.publishedAt
  )
    throw new Error("Published account mismatch");
  const window = observations[state.observations.length];
  if (!window) return false;
  const observed = await captureInstagramObservation(state, window);
  const next = { ...state, observations: [...state.observations, observed] };
  const nextWindow = observations[next.observations.length];
  const { error: updateError } = await db
    .from("studio_jobs")
    .update({
      output_text: JSON.stringify(next),
      updated_at: nextWindow ? iso(Date.parse(state.publishedAt) + nextWindow * 3600000) : NEVER,
    })
    .eq("id", row.id)
    .eq("user_id", owner)
    .eq("studio", STUDIO)
    .eq("status", "succeeded")
    .eq("output_text", row.output_text);
  if (updateError) throw new Error("Insight persistence failed");
  return true;
}

export async function runInstagramWorkerTick(db: SupabaseClient) {
  const cfg = instagramConfiguration();
  if (!cfg.enabled) return { enabled: false, processed: 0, observed: false };
  // Recheck ownership for unattended execution as well as interactive queueing.
  const { data: member, error } = await db
    .from("workspace_members")
    .select("role")
    .eq("workspace_id", cfg.workspace)
    .eq("user_id", cfg.owner)
    .maybeSingle();
  if (error || member?.role !== "owner")
    throw new Error("Instagram worker owner no longer authorized");
  let processed = 0;
  // 2 bounded operations leave time for the existing NEXUS worker.
  while (processed < 2 && (await publishOne(db, cfg.owner))) processed++;
  const observed = await observeOne(db, cfg.owner);
  return { enabled: true, processed, observed };
}
