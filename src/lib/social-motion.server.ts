import { correctedMotionPrompt } from "@/domain/creative-correction";
import { z } from "zod";
import { getConsoleAdminClient } from "@/services/supabase-console.server";
import { requireCustomerUserId } from "./customer-auth.server";
import { getStudioPrice } from "./studio-prices.server";
import { readCustomerEntitlement } from "./customer-entitlement.server";
import { assertStudioEntitlement } from "@/domain/entitlements";
import { validateSocialPackage } from "@/domain/social-production";
import {
  SOCIAL_IMAGE_MODEL,
  socialImageJobId,
  socialImageUnits,
} from "@/domain/social-image-render";
import { SOCIAL_VIDEO_MODEL, socialMotionUnits, socialVideoJobId } from "@/domain/social-motion";
import {
  getFalRequestResult,
  getFalRequestStatus,
  runFalModel,
} from "@/services/external-adapters.server";
import { readProviderRequestId } from "@/domain/provider-observation";
import {
  accountSocialMediaSpend,
  configuredSocialMediaCost,
  reserveSocialMediaSpend,
} from "@/services/social-media-budget.server";

type Input = {
  assetId: string;
  revision: number;
  assetIndex: number;
  sceneKey: string;
  expectedCredits: number;
  confirmedFrames: true;
};
export async function renderSocialMotion(input: Input) {
  return renderOwnedSocialMotion(input, await requireCustomerUserId());
}

export async function renderOwnedSocialMotion(
  input: Input,
  userId: string,
  replacements: Record<string, string> = {},
) {
  const db = getConsoleAdminClient();
  if (process.env["TRINITY_SOCIAL_VIDEO_ENABLED"] !== "true" || !process.env["FAL_KEY"])
    throw new Error("Social motion rendering is disabled");
  const { data: asset, error } = await db
    .from("studio_assets")
    .select("id,job_id,studio,brand_id,project_id,content_text,review_status,review_revision")
    .eq("id", input.assetId)
    .eq("user_id", userId)
    .maybeSingle();
  if (
    error ||
    !asset ||
    asset.studio !== "Social Studio" ||
    asset.review_status !== "approved" ||
    Number(asset.review_revision) !== input.revision
  )
    throw new Error("Approve the current storyboard before producing motion");
  const [original, review] = await Promise.all([
    db
      .from("studio_jobs")
      .select("output_text,status")
      .eq("id", asset.job_id)
      .eq("user_id", userId)
      .maybeSingle(),
    db
      .from("studio_asset_review_history")
      .select("review_status")
      .eq("asset_id", asset.id)
      .eq("user_id", userId)
      .eq("revision", input.revision)
      .maybeSingle(),
  ]);
  if (
    original.error ||
    review.error ||
    original.data?.status !== "succeeded" ||
    original.data.output_text !== asset.content_text ||
    review.data?.review_status !== "approved"
  )
    throw new Error("Original storyboard approval unavailable");
  const quality = validateSocialPackage(String(asset.content_text ?? ""), "");
  const selected = quality.passed ? quality.data?.assets[input.assetIndex] : undefined;
  const scene = selected && socialMotionUnits(selected).find((u) => u.id === input.sceneKey);
  if (!selected || !scene || scene.renderSeconds === null)
    throw new Error("Use a scene up to ten seconds; split longer scenes before rendering");
  const units = socialImageUnits(selected);
  const frameUrl = async (key: string) => {
    const frame = units.find((u) => u.key === key);
    if (!frame) throw new Error("Missing frame specification");
    const id =
      replacements[key] ??
      (await socialImageJobId({
        userId,
        assetId: input.assetId,
        revision: input.revision,
        assetIndex: input.assetIndex,
        key,
        prompt: frame.prompt,
      }));
    const { data: image, error: frameError } = await db
      .from("studio_jobs")
      .select("output_url,status")
      .eq("id", id)
      .eq("user_id", userId)
      .eq("model", SOCIAL_IMAGE_MODEL)
      .maybeSingle();
    if (frameError || image?.status !== "succeeded" || !image.output_url)
      throw new Error("Generate and review both owned keyframes first");
    const url = new URL(String(image.output_url));
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      !url.hostname.endsWith(".fal.media")
    )
      throw new Error("Unsupported frame media host");
    return { url: url.href, id };
  };
  const [start, end] = await Promise.all([
    frameUrl(scene.startFrameKey),
    frameUrl(scene.endFrameKey),
  ]);
  const { data: plan, error: planError } = await db.rpc("effective_customer_plan", {
    p_user: userId,
  });
  if (planError || typeof plan !== "string") throw new Error("Plan access unavailable");
  const entitlement = await readCustomerEntitlement(db, plan);
  for (const studio of ["Social Studio", "Cinema Studio"]) {
    const allowed = assertStudioEntitlement(entitlement, studio);
    if (!allowed.allowed) throw new Error(allowed.reason);
  }
  const cost = await getStudioPrice(db, "Cinema Studio");
  if (cost !== input.expectedCredits) throw new Error("Credit price changed");
  const id = await socialVideoJobId({
    userId,
    assetId: input.assetId,
    revision: input.revision,
    assetIndex: input.assetIndex,
    key: scene.id,
    prompt: correctedMotionPrompt(
      scene.prompt,
      replacements[scene.startFrameKey] || replacements[scene.endFrameKey]
        ? [start.id, end.id]
        : undefined,
    ),
  });
  const inserted = await db
    .from("studio_jobs")
    .insert({
      id,
      user_id: userId,
      project_id: asset.project_id,
      brand_id: asset.brand_id,
      studio: "Cinema Studio",
      prompt: scene.prompt,
      model: SOCIAL_VIDEO_MODEL,
      provider: "fal_ai",
      estimated_credits: cost,
      status: "running",
    })
    .select("id")
    .maybeSingle();
  if (inserted.error?.code === "23505") return readOwnedSocialMotionJob(id, userId);
  if (inserted.error || !inserted.data) throw new Error("Could not create motion job");
  let submitted = false;
  try {
    const reserve = await db.rpc("reserve_studio_credits", {
      p_user: userId,
      p_job: id,
      p_cost: cost,
    });
    if (reserve.error || reserve.data !== true) throw new Error("Insufficient credits");
    const reservation = await reserveSocialMediaSpend(
      db,
      configuredSocialMediaCost("video", scene.renderSeconds),
    );
    submitted = true;
    const result = await runFalModel(SOCIAL_VIDEO_MODEL, {
      image_url: start.url,
      end_image_url: end.url,
      prompt:
        scene.prompt +
        "\nUse natural movement across the entire clip; preserve first and last keyframes. No generated captions or soundtrack.",
      duration: scene.renderSeconds,
      resolution: "1080p",
      aspect_ratio: "9:16",
      fps: 24,
      generate_audio: false,
    });
    const externalId = readProviderRequestId(result);
    if (!externalId) throw new Error("No provider request identifier");
    const saved = await db.from("studio_media_jobs").insert({
      user_id: userId,
      studio_job_id: id,
      provider: "fal_ai",
      provider_job_id: externalId,
      model_id: SOCIAL_VIDEO_MODEL,
    });
    if (saved.error) throw new Error("Motion submission requires reconciliation");
    await accountSocialMediaSpend(db, reservation, {
      jobId: id,
      userId,
      model: SOCIAL_VIDEO_MODEL,
    });
    return { id, status: "submitted", mediaUrl: null };
  } catch (cause) {
    const message = submitted
      ? "Motion submission uncertain; do not replay automatically"
      : "Motion was not submitted";
    const saved = await db
      .from("studio_jobs")
      .update({
        status: submitted ? "running" : "failed",
        error: message,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .eq("user_id", userId);
    if (!submitted && !saved.error)
      await db.rpc("refund_studio_credits", { p_user: userId, p_job: id });
    throw new Error(message, { cause });
  }
}
export async function readSocialMotionJob(id: string) {
  return readOwnedSocialMotionJob(id, await requireCustomerUserId());
}

export async function readOwnedSocialMotionJob(id: string, userId: string) {
  const db = getConsoleAdminClient();
  const { data: job, error } = await db
    .from("studio_jobs")
    .select("status,output_url")
    .eq("id", id)
    .eq("user_id", userId)
    .eq("model", SOCIAL_VIDEO_MODEL)
    .maybeSingle();
  if (error || !job) throw new Error("Motion job unavailable");
  if (job.output_url && job.status === "succeeded")
    return { id, status: "result_available", mediaUrl: String(job.output_url) };
  const { data: media, error: mediaError } = await db
    .from("studio_media_jobs")
    .select("provider_job_id")
    .eq("studio_job_id", id)
    .eq("user_id", userId)
    .eq("model_id", SOCIAL_VIDEO_MODEL)
    .maybeSingle();
  if (mediaError) throw new Error("Motion provider job unavailable");
  if (!media)
    return {
      id,
      status: job.status === "failed" ? "failed" : "reconciliation_required",
      mediaUrl: null,
    };
  const providerId = String(media.provider_job_id);
  const status = z
    .object({ status: z.string() })
    .parse(await getFalRequestStatus(SOCIAL_VIDEO_MODEL, providerId)).status;
  if (status !== "COMPLETED") return { id, status, mediaUrl: null };
  const result = z
    .object({ video: z.object({ url: z.string().url() }) })
    .parse(await getFalRequestResult(SOCIAL_VIDEO_MODEL, providerId));
  const url = new URL(result.video.url);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    !url.hostname.endsWith(".fal.media")
  )
    throw new Error("Invalid motion result URL");
  const saved = await db
    .from("studio_jobs")
    .update({ status: "succeeded", output_url: url.href, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", userId);
  if (saved.error) throw new Error("Motion result persistence failed");
  return { id, status: "result_available", mediaUrl: url.href };
}
