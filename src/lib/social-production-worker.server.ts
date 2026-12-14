import { boundedImageCorrection } from "@/domain/creative-correction";
import { advanceAudioMaster, audioMasterCosts } from "./social-audio-master.server";
import { advancePictureMaster, pictureMasterCosts } from "./social-video-master.server";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireWorkspaceMember } from "@/services/supabase-console.server";
import { getStudioPrice } from "./studio-prices.server";
import { renderOwnedSocialImage, readOwnedSocialImageJob } from "./social-image-render.server";
import { renderOwnedSocialMotion, readOwnedSocialMotionJob } from "./social-motion.server";
import { inspectRenderedImageForUser } from "./rendered-quality.server";
import { socialImageJobId, socialImageUnits } from "@/domain/social-image-render";
import { socialMotionUnits } from "@/domain/social-motion";
import { validateSocialPackage } from "@/domain/social-production";

const STUDIO = "Social Production Batch";
const stateSchema = z.object({
  assetId: z.string().uuid(),
  revision: z.number().int().positive(),
  assetIndex: z.number().int().min(0).max(5),
  imageCredits: z.number().int().positive(),
  videoCredits: z.number().int().positive(),
  cursor: z.number().int().nonnegative(),
  correctionsRemaining: z.number().int().min(0).max(1).default(0),
  replacements: z.record(z.string(), z.string().uuid()).default({}),
  correction: z.string().max(1800).optional(),
  phase: z.enum(["images", "inspect", "motion", "assemble", "audio", "done"]),
  assemblePicture: z.boolean().default(false),
  finishAudio: z.boolean().default(false),
  audioStep: z.number().int().min(0).max(40).default(0),
  silentPicture: z.string().url().optional(),
  pictureStep: z.number().int().min(0).max(3).default(0),
  pending: z.string().uuid().nullable(),
  polls: z.number().int().min(0).max(30),
});
type State = z.infer<typeof stateSchema>;
function configuration() {
  return {
    enabled: process.env["TRINITY_UNATTENDED_PRODUCTION_ENABLED"] === "true",
    userId: process.env["TRINITY_PLATFORM_OWNER_USER_ID"] ?? "",
    workspaceId: process.env["TRINITY_INSTAGRAM_OWNER_WORKSPACE_ID"] ?? "",
  };
}
async function readAsset(
  db: SupabaseClient,
  userId: string,
  state: Pick<State, "assetId" | "revision" | "assetIndex">,
) {
  const { data, error } = await db
    .from("studio_assets")
    .select("content_text,review_status,review_revision")
    .eq("id", state.assetId)
    .eq("user_id", userId)
    .eq("studio", "Social Studio")
    .maybeSingle();
  if (
    error ||
    data?.review_status !== "approved" ||
    Number(data.review_revision) !== state.revision
  )
    throw new Error("Current storyboard approval required");
  const validated = validateSocialPackage(String(data.content_text ?? ""), "");
  const selected = validated.passed ? validated.data?.assets[state.assetIndex] : undefined;
  if (!selected) throw new Error("Invalid creative");
  return selected;
}

export async function queueSocialProduction(input: {
  assetId: string;
  revision: number;
  assetIndex: number;
  maxCredits: number;
  assemblePicture?: boolean | undefined;
  finishAudio?: boolean | undefined;
  allowCorrection?: boolean | undefined;
  confirmed: true;
}) {
  const ctx = await requireWorkspaceMember();
  const cfg = configuration();
  if (
    !cfg.enabled ||
    ctx.role !== "owner" ||
    ctx.userId !== cfg.userId ||
    ctx.workspaceId !== cfg.workspaceId
  )
    throw new Error("Owner unattended production is disabled");
  const asset = await readAsset(ctx.db, ctx.userId, input);
  if (input.finishAudio && !input.assemblePicture)
    throw new Error("Soundtrack requires picture assembly");
  if (input.finishAudio) audioMasterCosts();
  if (input.assemblePicture) {
    if (asset.format === "instagram_carousel") throw new Error("Picture assembly requires video");
    pictureMasterCosts();
  }
  const [imageCredits, videoCredits] = await Promise.all([
    getStudioPrice(ctx.db, "Image Studio"),
    getStudioPrice(ctx.db, "Cinema Studio"),
  ]);
  const units = socialImageUnits(asset),
    motion = socialMotionUnits(asset);
  if (motion.some((u) => u.renderSeconds === null))
    throw new Error("Split scenes longer than supported render duration");
  const total =
    (units.length + (input.allowCorrection ? 1 : 0)) * imageCredits + motion.length * videoCredits;
  if (total > input.maxCredits) throw new Error("Batch exceeds approved credits: " + total);
  const state = stateSchema.parse({
    assetId: input.assetId,
    revision: input.revision,
    assetIndex: input.assetIndex,
    imageCredits,
    videoCredits,
    cursor: 0,
    correctionsRemaining: input.allowCorrection ? 1 : 0,
    phase: "images",
    assemblePicture: input.assemblePicture ?? false,
    finishAudio: input.finishAudio ?? false,
    pending: null,
    polls: 0,
  });
  const id = await socialImageJobId({
    userId: ctx.userId,
    assetId: state.assetId,
    revision: state.revision,
    assetIndex: state.assetIndex,
    key: input.finishAudio
      ? "batch-sound-v1"
      : input.assemblePicture
        ? "batch-picture-v1"
        : "batch-v1",
    prompt: input.allowCorrection ? "unattended-correction-v1" : "unattended",
  });
  const { error } = await ctx.db.from("studio_jobs").insert({
    id,
    user_id: ctx.userId,
    studio: STUDIO,
    prompt: JSON.stringify(state),
    output_text: JSON.stringify(state),
    model: "production-batch",
    provider: "internal",
    estimated_credits: 0,
    status: "queued",
  });
  if (error && error.code !== "23505") throw new Error("Unable to queue production");
  return { id, total, existing: error?.code === "23505" };
}

export async function runSocialProductionTick(db: SupabaseClient) {
  const cfg = configuration();
  if (!cfg.enabled || !cfg.userId || !cfg.workspaceId) return false;
  const { data: member, error: membershipError } = await db
    .from("workspace_members")
    .select("role")
    .eq("workspace_id", cfg.workspaceId)
    .eq("user_id", cfg.userId)
    .maybeSingle();
  if (membershipError || member?.role !== "owner") throw new Error("Production owner unavailable");
  const stale = await db
    .from("studio_jobs")
    .update({
      status: "failed",
      error: "Interrupted production step; reconcile provider before restarting",
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", cfg.userId)
    .eq("studio", STUDIO)
    .eq("status", "running")
    .lt("updated_at", new Date(Date.now() - 5 * 60_000).toISOString());
  if (stale.error) throw new Error("Production recovery unavailable");
  const { data: row, error } = await db
    .from("studio_jobs")
    .select("id,output_text")
    .eq("user_id", cfg.userId)
    .eq("studio", STUDIO)
    .eq("status", "queued")
    .lte("updated_at", new Date().toISOString())
    .order("updated_at")
    .limit(1)
    .maybeSingle();
  if (error) throw new Error("Production queue unavailable");
  if (!row) return false;
  const { data: claim, error: claimError } = await db
    .from("studio_jobs")
    .update({ status: "running", updated_at: new Date().toISOString() })
    .eq("id", row.id)
    .eq("user_id", cfg.userId)
    .eq("status", "queued")
    .eq("output_text", row.output_text)
    .select("id")
    .maybeSingle();
  if (claimError || !claim) return false;
  try {
    const state = stateSchema.parse(JSON.parse(String(row.output_text)));
    const asset = await readAsset(db, cfg.userId, state);
    const imageUnits = socialImageUnits(asset),
      motion = socialMotionUnits(asset);
    const base = { assetId: state.assetId, revision: state.revision, assetIndex: state.assetIndex };
    let next: State = state;
    let finalPicture: string | undefined;
    if (state.phase === "images") {
      const unit = imageUnits[state.cursor];
      if (!unit) next = { ...state, phase: "inspect", cursor: 0, pending: null, polls: 0 };
      else {
        const result = state.pending
          ? await readOwnedSocialImageJob(state.pending, cfg.userId)
          : await renderOwnedSocialImage(
              { ...base, unitKey: unit.key, expectedCredits: state.imageCredits },
              cfg.userId,
            );
        if (result.status === "result_available")
          next = { ...state, cursor: state.cursor + 1, pending: null, polls: 0 };
        else if (
          ["submitted", "IN_QUEUE", "IN_PROGRESS"].includes(result.status) &&
          state.polls < 30
        )
          next = { ...state, pending: result.id, polls: state.polls + 1 };
        else throw new Error("Image requires reconciliation");
      }
    } else if (state.phase === "inspect") {
      const unit = imageUnits[state.cursor];
      if (!unit)
        next = {
          ...state,
          phase: motion.length ? "motion" : "done",
          cursor: 0,
          pending: null,
          polls: 0,
        };
      else {
        const imageId =
          state.replacements[unit.key] ??
          (await socialImageJobId({
            ...base,
            userId: cfg.userId,
            key: unit.key,
            prompt: unit.prompt,
          }));
        if (state.correction) {
          const result = state.pending
            ? await readOwnedSocialImageJob(state.pending, cfg.userId)
            : await renderOwnedSocialImage(
                { ...base, unitKey: unit.key, expectedCredits: state.imageCredits },
                cfg.userId,
                state.correction,
              );
          if (result.status === "result_available")
            next = {
              ...state,
              replacements: { ...state.replacements, [unit.key]: result.id },
              correction: undefined,
              pending: null,
              polls: 0,
            };
          else if (
            ["submitted", "IN_QUEUE", "IN_PROGRESS"].includes(result.status) &&
            state.polls < 30
          )
            next = { ...state, pending: result.id, polls: state.polls + 1 };
          else throw new Error("Corrected image requires reconciliation");
        } else {
          const review = await inspectRenderedImageForUser(imageId, cfg.userId);
          if (review.disposition === "candidate_for_approval")
            next = { ...state, cursor: state.cursor + 1 };
          else {
            const correction = boundedImageCorrection(review.report, state.correctionsRemaining);
            if (!correction) throw new Error("Rendered visual needs creative review; batch paused");
            next = {
              ...state,
              correction,
              correctionsRemaining: state.correctionsRemaining - 1,
              pending: null,
              polls: 0,
            };
          }
        }
      }
    } else if (state.phase === "motion") {
      const unit = motion[state.cursor];
      if (!unit)
        next = {
          ...state,
          phase: state.assemblePicture ? "assemble" : "done",
          pending: null,
          polls: 0,
        };
      else {
        const result = state.pending
          ? await readOwnedSocialMotionJob(state.pending, cfg.userId)
          : await renderOwnedSocialMotion(
              {
                ...base,
                sceneKey: unit.id,
                expectedCredits: state.videoCredits,
                confirmedFrames: true,
              },
              cfg.userId,
              state.replacements,
            );
        if (result.status === "result_available")
          next = { ...state, cursor: state.cursor + 1, pending: null, polls: 0 };
        else if (
          ["submitted", "IN_QUEUE", "IN_PROGRESS"].includes(result.status) &&
          state.polls < 30
        )
          next = { ...state, pending: result.id, polls: state.polls + 1 };
        else throw new Error("Motion requires reconciliation");
      }
    }
    if (state.phase === "assemble") {
      if (asset.format === "instagram_carousel")
        throw new Error("Picture assembly requires motion");
      const master = await advancePictureMaster(
        {
          db,
          userId: cfg.userId,
          batchId: String(row.id),
          ...base,
          replacements: state.replacements,
        },
        asset,
        state.pictureStep,
      );
      if (master.status === "complete") {
        if (state.finishAudio)
          next = { ...state, phase: "audio", silentPicture: master.url, polls: 0 };
        else {
          finalPicture = master.url;
          next = { ...state, phase: "done", polls: 0 };
        }
      } else if (master.status === "advance")
        next = { ...state, pictureStep: master.step, polls: 0 };
      else if (state.polls < 30)
        next = { ...state, pictureStep: master.step, polls: state.polls + 1 };
      else throw new Error("Picture assembly poll limit; review provider state");
    }
    if (state.phase === "audio") {
      if (asset.format === "instagram_carousel" || !state.silentPicture)
        throw new Error("Picture master missing");
      const audio = await advanceAudioMaster(
        { db, userId: cfg.userId, batchId: String(row.id), ...base },
        asset,
        state.silentPicture,
      );
      if (audio.status === "complete") {
        finalPicture = audio.url;
        next = { ...state, phase: "done", polls: 0 };
      } else if (audio.step !== state.audioStep || state.polls < 30)
        next = {
          ...state,
          audioStep: audio.step,
          polls: audio.step === state.audioStep ? state.polls + 1 : 0,
        };
      else throw new Error("Soundtrack poll limit; review provider state");
    }
    const saved = await db
      .from("studio_jobs")
      .update({
        ...(finalPicture ? { output_url: finalPicture } : {}),
        output_text: JSON.stringify(next),
        status: next.phase === "done" ? "succeeded" : "queued",
        updated_at: new Date(Date.now() + 30000).toISOString(),
      })
      .eq("id", row.id)
      .eq("user_id", cfg.userId)
      .eq("status", "running");
    if (saved.error) throw new Error("Batch persistence unavailable");
  } catch (e) {
    await db
      .from("studio_jobs")
      .update({
        status: "failed",
        error: e instanceof Error ? e.message.slice(0, 300) : "Production requires reconciliation",
        updated_at: new Date().toISOString(),
      })
      .eq("id", row.id)
      .eq("user_id", cfg.userId)
      .eq("status", "running");
  }
  return true;
}

export async function readSocialProductionBatch(id: string) {
  const ctx = await requireWorkspaceMember();
  const cfg = configuration();
  if (ctx.role !== "owner" || ctx.userId !== cfg.userId || ctx.workspaceId !== cfg.workspaceId)
    throw new Error("Production owner required");
  const { data, error } = await ctx.db
    .from("studio_jobs")
    .select("status,output_text,output_url,error")
    .eq("id", id)
    .eq("user_id", ctx.userId)
    .eq("studio", STUDIO)
    .maybeSingle();
  if (error || !data) throw new Error("Production batch unavailable");
  const state = stateSchema.parse(JSON.parse(String(data.output_text)));
  const corrected = await Promise.all(
    Object.entries(state.replacements).map(async ([key, jobId]) => {
      const result = await ctx.db
        .from("studio_jobs")
        .select("output_url")
        .eq("id", jobId)
        .eq("user_id", ctx.userId)
        .eq("status", "succeeded")
        .maybeSingle();
      return {
        key,
        url: result.error || !result.data?.output_url ? null : String(result.data.output_url),
      };
    }),
  );
  return {
    corrected,
    status: String(data.status),
    phase: state.phase,
    cursor: state.cursor,
    pictureStep: state.pictureStep,
    audioStep: state.audioStep,
    finishAudio: state.finishAudio,
    correctionsRemaining: state.correctionsRemaining,
    correctedFrames: Object.keys(state.replacements).length,
    error: typeof data.error === "string" ? data.error : null,
    pictureUrl:
      data.status === "succeeded" && state.assemblePicture && data.output_url
        ? String(data.output_url)
        : null,
  };
}
