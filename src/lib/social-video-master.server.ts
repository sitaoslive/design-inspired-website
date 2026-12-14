import { correctedMotionPrompt } from "@/domain/creative-correction";
import { socialImageUnits } from "@/domain/social-image-render";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { socialImageJobId } from "@/domain/social-image-render";
import { socialMotionUnits, socialVideoJobId, SOCIAL_VIDEO_MODEL } from "@/domain/social-motion";
import {
  pictureComposition,
  trustedFalMediaUrl,
  verifyPictureMetadata,
  PICTURE_COMPOSE_MODEL,
  PICTURE_METADATA_MODEL,
  PICTURE_MIDDLE_MODEL,
} from "@/domain/social-video-master";
import type { SocialPackage } from "@/domain/social-production";
import {
  getFalRequestStatus,
  getFalRequestResult,
  runFalModel,
} from "@/services/external-adapters.server";
import {
  reserveSocialMediaSpend,
  accountSocialMediaSpend,
} from "@/services/social-media-budget.server";
import { readProviderRequestId } from "@/domain/provider-observation";
import { inspectRenderedSamples } from "./rendered-quality.server";

type Asset = Exclude<SocialPackage["assets"][number], { format: "instagram_carousel" }>;
export type PictureContext = {
  db: SupabaseClient;
  userId: string;
  batchId: string;
  assetId: string;
  revision: number;
  assetIndex: number;
  replacements?: Record<string, string>;
};

export function pictureMasterCosts() {
  if (process.env["TRINITY_SOCIAL_MASTER_ENABLED"] !== "true" || !process.env["FAL_KEY"])
    throw new Error("Picture assembly is not enabled");
  const values = [
    "TRINITY_SOCIAL_COMPOSE_MAX_CENTS",
    "TRINITY_SOCIAL_METADATA_MAX_CENTS",
    "TRINITY_SOCIAL_FRAME_MAX_CENTS",
  ].map((key) => Number(process.env[key]));
  if (values.some((n) => !Number.isSafeInteger(n) || n < 1 || n > 10000))
    throw new Error("Configure verified picture assembly cost ceilings");
  return { compose: values[0]!, metadata: values[1]!, middle: values[2]! };
}

export async function runPictureUtility(
  ctx: PictureContext,
  model: string,
  input: Record<string, unknown>,
  cents: number,
) {
  const { db, userId, batchId } = ctx;
  const id = await socialImageJobId({
    userId,
    assetId: batchId,
    revision: 1,
    assetIndex: 0,
    key: model,
    prompt: JSON.stringify(input),
  });
  const old = await db
    .from("studio_jobs")
    .select("status,output_text")
    .eq("id", id)
    .eq("user_id", userId)
    .eq("model", model)
    .maybeSingle();
  if (old.error) throw new Error("Assembly history unavailable");
  if (old.data?.status === "succeeded")
    return {
      status: "complete" as const,
      raw: JSON.parse(String(old.data.output_text)) as unknown,
    };
  if (old.data) {
    if (old.data.status !== "running") throw new Error("Assembly utility requires review");
    const saved = await db
      .from("studio_media_jobs")
      .select("provider_job_id")
      .eq("studio_job_id", id)
      .eq("user_id", userId)
      .eq("model_id", model)
      .maybeSingle();
    if (saved.error || !saved.data) throw new Error("Assembly submission uncertain");
    const external = String(saved.data.provider_job_id);
    const status = z
      .object({ status: z.string() })
      .parse(await getFalRequestStatus(model, external)).status;
    if (["IN_QUEUE", "IN_PROGRESS"].includes(status)) return { status: "pending" as const };
    if (status !== "COMPLETED") throw new Error("Assembly provider did not complete");
    const raw = await getFalRequestResult(model, external);
    const serialized = JSON.stringify(raw);
    if (!serialized || serialized.length > 50000) throw new Error("Assembly result invalid");
    const result = await db
      .from("studio_jobs")
      .update({
        status: "succeeded",
        output_text: serialized,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .eq("user_id", userId)
      .eq("status", "running")
      .select("id")
      .maybeSingle();
    if (result.error || !result.data) throw new Error("Assembly result needs reconciliation");
    return { status: "complete" as const, raw };
  }
  const inserted = await db.from("studio_jobs").insert({
    id,
    user_id: userId,
    studio: "Social Picture Master",
    prompt: JSON.stringify(input),
    model,
    provider: "fal_ai",
    estimated_credits: 0,
    status: "running",
  });
  if (inserted.error) throw new Error("Assembly utility already claimed or unavailable");
  try {
    const reservation = await reserveSocialMediaSpend(db, cents);
    const external = readProviderRequestId(await runFalModel(model, input));
    if (!external) throw new Error("Assembly request not confirmed");
    const stored = await db.from("studio_media_jobs").insert({
      user_id: userId,
      studio_job_id: id,
      provider: "fal_ai",
      provider_job_id: external,
      model_id: model,
    });
    if (stored.error) throw new Error("Assembly provider link unavailable");
    await accountSocialMediaSpend(db, reservation, { jobId: id, userId, model });
    return { status: "pending" as const };
  } catch (cause) {
    await db
      .from("studio_jobs")
      .update({ status: "failed", error: "Assembly requires reconciliation; no automatic replay" })
      .eq("id", id)
      .eq("user_id", userId)
      .eq("status", "running");
    throw new Error("Assembly utility not confirmed", { cause });
  }
}

export async function advancePictureMaster(ctx: PictureContext, asset: Asset, step: number) {
  const costs = pictureMasterCosts();
  const clips = await Promise.all(
    socialMotionUnits(asset).map(async (unit) => {
      const replacements = ctx.replacements ?? {};
      const frameId = async (key: string) => {
        if (replacements[key]) return replacements[key];
        const frame = socialImageUnits(asset).find((f) => f.key === key);
        if (!frame) throw new Error("Missing source frame");
        return socialImageJobId({
          userId: ctx.userId,
          assetId: ctx.assetId,
          revision: ctx.revision,
          assetIndex: ctx.assetIndex,
          key,
          prompt: frame.prompt,
        });
      };
      const frameIds: [string, string] | undefined =
        replacements[unit.startFrameKey] || replacements[unit.endFrameKey]
          ? [await frameId(unit.startFrameKey), await frameId(unit.endFrameKey)]
          : undefined;
      const id = await socialVideoJobId({
        userId: ctx.userId,
        assetId: ctx.assetId,
        revision: ctx.revision,
        assetIndex: ctx.assetIndex,
        key: unit.id,
        prompt: correctedMotionPrompt(unit.prompt, frameIds),
      });
      const row = await ctx.db
        .from("studio_jobs")
        .select("output_url")
        .eq("id", id)
        .eq("user_id", ctx.userId)
        .eq("model", SOCIAL_VIDEO_MODEL)
        .eq("status", "succeeded")
        .maybeSingle();
      if (row.error || !row.data?.output_url) throw new Error("Verified source clip unavailable");
      return {
        startMs: unit.startMs,
        durationMs: unit.durationMs,
        url: String(row.data.output_url),
      };
    }),
  );
  const composition = pictureComposition(clips, asset.durationMs);
  const picture = await runPictureUtility(ctx, PICTURE_COMPOSE_MODEL, composition, costs.compose);
  if (picture.status === "pending") return { step: 0, status: "pending" as const };
  const url = trustedFalMediaUrl(
    z.object({ video_url: z.string().url() }).parse(picture.raw).video_url,
  );
  if (step < 1) return { step: 1, status: "advance" as const };
  const metadata = await runPictureUtility(
    ctx,
    PICTURE_METADATA_MODEL,
    { media_url: url, extract_frames: true },
    costs.metadata,
  );
  if (metadata.status === "pending") return { step: 1, status: "pending" as const };
  const details = verifyPictureMetadata(metadata.raw, asset.durationMs);
  if (step < 2) return { step: 2, status: "advance" as const };
  const middle = await runPictureUtility(
    ctx,
    PICTURE_MIDDLE_MODEL,
    { video_url: url, frame_type: "middle" },
    costs.middle,
  );
  if (middle.status === "pending") return { step: 2, status: "pending" as const };
  const middleUrl = trustedFalMediaUrl(
    z.object({ images: z.array(z.object({ url: z.string().url() })).min(1) }).parse(middle.raw)
      .images[0]!.url,
  );
  if (step < 3) return { step: 3, status: "advance" as const };
  const review = await inspectRenderedSamples({
    renderId: ctx.batchId,
    userId: ctx.userId,
    urls: [details.first, middleUrl, details.last],
    prompt: JSON.stringify({
      concept: asset.concept,
      visualSystem: asset.visualSystem,
      scenes: asset.scenes.map((s) => ({ role: s.role, action: s.action, camera: s.camera })),
    }),
    kind: "picture",
  });
  if (review.disposition !== "candidate_for_approval")
    throw new Error("Sampled picture review requires creative correction");
  return { step: 3, status: "complete" as const, url, details, score: review.score };
}
