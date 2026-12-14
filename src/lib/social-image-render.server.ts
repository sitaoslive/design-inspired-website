import {
  reserveSocialMediaSpend,
  accountSocialMediaSpend,
  configuredSocialMediaCost,
} from "@/services/social-media-budget.server";
import { requireCustomerUserId } from "./customer-auth.server";
import { getConsoleAdminClient } from "@/services/supabase-console.server";
import { getStudioPrice } from "./studio-prices.server";
import { readCustomerEntitlement } from "./customer-entitlement.server";
import { assertStudioEntitlement } from "@/domain/entitlements";
import { socialPackageSchema, validateSocialPackage } from "@/domain/social-production";
import {
  SOCIAL_IMAGE_MODEL,
  socialImageJobId,
  socialImageUnits,
} from "@/domain/social-image-render";
import { runFalModel } from "@/services/external-adapters.server";
import { readProviderRequestId } from "@/domain/provider-observation";
import { pollOwnedStudioMediaJob } from "./studios-media.server";

type Input = {
  assetId: string;
  revision: number;
  assetIndex: number;
  unitKey: string;
  expectedCredits: number;
};
export async function renderSocialImage(input: Input) {
  return renderOwnedSocialImage(input, await requireCustomerUserId());
}

export async function renderOwnedSocialImage(input: Input, userId: string, correction?: string) {
  const db = getConsoleAdminClient();
  if (process.env["TRINITY_SOCIAL_RENDER_ENABLED"] !== "true" || !process.env["FAL_KEY"])
    throw new Error(
      "Social image rendering is disabled until a media provider and budget are configured.",
    );
  const { data: asset, error } = await db
    .from("studio_assets")
    .select(
      "id,user_id,job_id,project_id,brand_id,studio,content_text,review_status,review_revision",
    )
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
    throw new Error("Approve the current saved social production specification before rendering.");
  const raw = String(asset.content_text ?? "");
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
    original.data.output_text !== raw ||
    review.data?.review_status !== "approved"
  )
    throw new Error(
      "The approved specification could not be matched to its original production job.",
    );
  const quality = validateSocialPackage(raw, "");
  if (!quality.passed) throw new Error("The saved production specification failed validation.");
  const parsed = socialPackageSchema.parse(JSON.parse(raw));
  const selected = parsed.assets[input.assetIndex];
  const unit = selected && socialImageUnits(selected).find((u) => u.key === input.unitKey);
  if (!unit) throw new Error("Invalid production unit");
  const { data: plan, error: planError } = await db.rpc("effective_customer_plan", {
    p_user: userId,
  });
  if (planError || typeof plan !== "string") throw new Error("Plan access unavailable");
  const entitlement = await readCustomerEntitlement(db, plan);
  for (const studio of ["Social Studio", "Image Studio"]) {
    const allowed = assertStudioEntitlement(entitlement, studio);
    if (!allowed.allowed) throw new Error(allowed.reason);
  }
  const cost = await getStudioPrice(db, "Image Studio");
  if (input.expectedCredits !== cost)
    throw new Error("Credit price changed; refresh before approving.");
  const prompt = correction ? unit.prompt + "\n" + correction : unit.prompt;
  const id = await socialImageJobId({
    userId,
    assetId: input.assetId,
    revision: input.revision,
    assetIndex: input.assetIndex,
    key: unit.key,
    prompt,
  });
  // Insert exactly once, BEFORE credit reservation or external submission. Unknown outcomes are never replayed.
  const inserted = await db
    .from("studio_jobs")
    .insert({
      id,
      user_id: userId,
      project_id: asset.project_id,
      brand_id: asset.brand_id,
      studio: "Image Studio",
      prompt,
      model: SOCIAL_IMAGE_MODEL,
      provider: "fal_ai",
      estimated_credits: cost,
      status: "running",
    })
    .select("id")
    .maybeSingle();
  if (inserted.error?.code === "23505") return readOwnedSocialImageJob(id, userId);
  if (inserted.error || !inserted.data) throw new Error("Could not create production job");
  let submissionStarted = false;
  try {
    const reserve = await db.rpc("reserve_studio_credits", {
      p_user: userId,
      p_job: id,
      p_cost: cost,
    });
    if (reserve.error || reserve.data !== true)
      throw new Error("Not enough credits or reservation unavailable");
    const reservation = await reserveSocialMediaSpend(db, configuredSocialMediaCost("image"));
    submissionStarted = true;
    const result = await runFalModel(SOCIAL_IMAGE_MODEL, {
      prompt,
      image_size: { width: unit.width, height: unit.height },
      num_images: 1,
      output_format: "png",
    });
    const externalId = readProviderRequestId(result);
    if (!externalId) throw new Error("Provider returned no verifiable request ID");
    const saved = await db.from("studio_media_jobs").insert({
      user_id: userId,
      studio_job_id: id,
      provider: "fal_ai",
      provider_job_id: externalId,
      model_id: SOCIAL_IMAGE_MODEL,
    });
    if (saved.error) throw new Error("Provider submission requires reconciliation");
    await accountSocialMediaSpend(db, reservation, {
      jobId: id,
      userId,
      model: SOCIAL_IMAGE_MODEL,
    });
    return { id, status: "submitted", mediaUrl: null as string | null };
  } catch (err) {
    const failure = submissionStarted
      ? "Submission outcome uncertain; reconcile provider before retrying."
      : "No provider request was submitted.";
    const saved = await db
      .from("studio_jobs")
      .update({
        status: submissionStarted ? "running" : "failed",
        error: failure,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .eq("user_id", userId);
    if (!submissionStarted && !saved.error)
      await db.rpc("refund_studio_credits", { p_user: userId, p_job: id });
    throw new Error(failure, { cause: err });
  }
}
export async function readSocialImageJob(id: string) {
  return readOwnedSocialImageJob(id, await requireCustomerUserId());
}

export async function readOwnedSocialImageJob(id: string, userId: string) {
  const db = getConsoleAdminClient();
  const { data: job, error } = await db
    .from("studio_jobs")
    .select("id,status,output_url,error")
    .eq("id", id)
    .eq("user_id", userId)
    .eq("model", SOCIAL_IMAGE_MODEL)
    .maybeSingle();
  if (error || !job) throw new Error("Production job unavailable");
  if (job.output_url && job.status === "succeeded")
    return { id, status: "result_available", mediaUrl: String(job.output_url) };
  const { data: media, error: mediaError } = await db
    .from("studio_media_jobs")
    .select("provider_job_id")
    .eq("studio_job_id", id)
    .eq("user_id", userId)
    .eq("provider", "fal_ai")
    .maybeSingle();
  if (mediaError) throw new Error("Could not verify provider job");
  if (!media)
    return {
      id,
      status: job.status === "failed" ? "failed" : "reconciliation_required",
      mediaUrl: null,
    };
  const result = await pollOwnedStudioMediaJob(
    {
      provider: "fal_ai",
      jobId: String(media.provider_job_id),
      modelId: SOCIAL_IMAGE_MODEL,
    },
    userId,
  );
  if (result.mediaUrl && result.status === "COMPLETED") {
    const saved = await db
      .from("studio_jobs")
      .update({ status: "succeeded", updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("user_id", userId);
    if (saved.error) throw new Error("Unable to finalize production job");
    return { id, status: "result_available", mediaUrl: result.mediaUrl };
  }
  return { id, status: result.status, mediaUrl: null };
}
