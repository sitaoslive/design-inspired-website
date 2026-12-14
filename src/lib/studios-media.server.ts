import { getConsoleAdminClient, isMissingTableError } from "@/services/supabase-console.server";
import { regenerateSingleBibleScene } from "@/services/continuity.server";
import {
  getFalRequestResult,
  getFalRequestStatus,
  getLtxGenerationStatus,
} from "@/services/external-adapters.server";
import { sendTelegramAlert } from "@/services/telegram.server";
import { requireCustomerUserId } from "./customer-auth.server";
import { requireCinemaAccess } from "./cinema.server";
import type { BrandDnaRow } from "./studios.server";
import { recordCustomerIntelligenceEvent } from "./customer-intelligence.server";
import {
  getPrivateStudioMediaUrl,
  persistStudioProviderMedia,
} from "./studio-media-storage.server";

export async function regenerateCustomerBibleScene(input: {
  bibleId: string;
  sceneNumber: number;
  feedback: string;
}) {
  const userId = await requireCustomerUserId();
  const db = getConsoleAdminClient();
  await requireCinemaAccess(db, userId);
  const { data: bible, error: bibleError } = await db
    .from("video_production_bibles")
    .select("brand_id")
    .eq("id", input.bibleId)
    .eq("user_id", userId)
    .maybeSingle();
  if (bibleError || !bible) throw new Error("Production plan unavailable");
  const result = await regenerateSingleBibleScene({
    db,
    userId,
    bibleId: input.bibleId,
    sceneNumber: input.sceneNumber,
    feedback: input.feedback,
  });
  try {
    await recordCustomerIntelligenceEvent({
      userId,
      brandId: typeof bible.brand_id === "string" ? bible.brand_id : null,
      signalType: "revision_requested",
      dimension: "creative",
      signal: {
        sceneNumber: input.sceneNumber,
        feedback: input.feedback.slice(0, 1500),
        scope: bible.brand_id ? "brand" : "none",
        bibleId: input.bibleId,
      },
      provenance: "customer_confirmed",
      confidence: 1,
    });
  } catch (signalError) {
    console.error("Cinema revision intelligence event could not be recorded", signalError);
  }
  return result;
}

export async function deleteCustomerAsset(assetId: string): Promise<{ ok: boolean }> {
  const userId = await requireCustomerUserId();
  const db = getConsoleAdminClient();
  const { data: asset, error: readError } = await db
    .from("studio_assets")
    .select("storage_path")
    .eq("id", assetId)
    .eq("user_id", userId)
    .maybeSingle();
  if (readError || !asset) throw new Error("Asset unavailable");
  if (typeof asset.storage_path === "string" && asset.storage_path) {
    const { error: storageError } = await db.storage
      .from("customer-assets")
      .remove([asset.storage_path]);
    if (storageError) throw new Error("Private media could not be removed");
  }
  const { error } = await db.from("studio_assets").delete().eq("id", assetId).eq("user_id", userId);
  if (error) throw new Error(error.message);
  return { ok: true };
}

export async function submitSupportInquiry(input: {
  name: string;
  email: string;
  topic: string;
  message: string;
}): Promise<{ ok: boolean }> {
  try {
    const db = getConsoleAdminClient();
    const { error } = await db.from("support_inquiries").insert({
      name: input.name,
      email: input.email.toLowerCase(),
      topic: input.topic,
      message: input.message,
    });
    if (error && !isMissingTableError(error)) {
      throw new Error(error.message);
    }
    await sendTelegramAlert(
      "prospect.replied",
      `New contact inquiry (${input.topic}) from ${input.name}: ${input.message.slice(0, 200)}`,
    );
    return { ok: true };
  } catch (err) {
    throw new Error(err instanceof Error ? err.message : "Could not submit inquiry", {
      cause: err,
    });
  }
}

export function isSafePublicWebsiteUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl.trim());
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Only http/https website URLs are supported.");
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.startsWith("127.") ||
    host.startsWith("10.") ||
    host.startsWith("192.168.") ||
    host.startsWith("169.254.") ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
    host === "::1"
  ) {
    throw new Error("Private or local network URLs are not permitted.");
  }
  return parsed;
}

/** No arbitrary server-side URL fetching. A customer may supply the page text
 * directly; retain it as evidence rather than inventing missing identity facts. */
export async function extractBrandDnaFromWebsite(
  websiteUrl: string,
  websiteText = "",
): Promise<BrandDnaRow & { industry: string; sourceStatus: "provided_text" | "domain_only" }> {
  await requireCustomerUserId();
  const safeUrl = isSafePublicWebsiteUrl(websiteUrl);
  if (safeUrl.username || safeUrl.password)
    throw new Error("Website URL must not contain credentials");
  const source = websiteText.trim().slice(0, 1400);
  return {
    brand_name: safeUrl.hostname.replace(/^www\./, ""),
    industry: "",
    audience: "",
    tone: "",
    colors: "",
    visual_style: "",
    references_notes: (
      "Website supplied by customer: " +
      safeUrl.origin +
      safeUrl.pathname +
      (source ? "\nCustomer-provided page excerpt: " + source : "\nNo page content retrieved.")
    ).slice(0, 2000),
    sourceStatus: source ? "provided_text" : "domain_only",
  };
}

function normalizeProviderStatus(value: unknown): "completed" | "failed" | "processing" {
  const status = typeof value === "string" ? value.toLowerCase() : "processing";
  if (["completed", "complete", "succeeded", "success", "ready"].includes(status))
    return "completed";
  if (["failed", "error", "cancelled", "canceled", "aborted"].includes(status)) return "failed";
  return "processing";
}

export async function pollStudioMediaJob(input: {
  provider: "ltx_studio" | "fal_ai";
  jobId: string;
  modelId: string;
}): Promise<{ status: string; mediaUrl: string | null }> {
  const userId = await requireCustomerUserId();
  const db = getConsoleAdminClient();
  const { data: ownedJob, error: ownershipError } = await db
    .from("studio_media_jobs")
    .select("provider_job_id,studio_job_id,storage_path,status")
    .eq("user_id", userId)
    .eq("provider", input.provider)
    .eq("provider_job_id", input.jobId)
    .eq("model_id", input.modelId)
    .maybeSingle();
  if (ownershipError || !ownedJob) throw new Error("Media job unavailable");

  if (typeof ownedJob.storage_path === "string" && ownedJob.storage_path) {
    const { data: sourceJob, error: sourceError } = await db
      .from("studio_jobs")
      .select("cinema_bible_id")
      .eq("id", ownedJob.studio_job_id)
      .eq("user_id", userId)
      .maybeSingle();
    if (sourceError || !sourceJob) throw new Error("Private media source job unavailable");
    if (sourceJob.cinema_bible_id) {
      const [{ error: jobError }, { error: usageError }] = await Promise.all([
        db
          .from("studio_jobs")
          .update({
            status: "succeeded",
            error: null,
            updated_at: new Date().toISOString(),
          })
          .eq("id", ownedJob.studio_job_id)
          .eq("user_id", userId),
        db.rpc("confirm_customer_service_usage", {
          p_user: userId,
          p_idempotency: "cinema-render:" + String(ownedJob.studio_job_id),
        }),
      ]);
      if (jobError || usageError)
        throw new Error("Completed Cinema media requires usage reconciliation");
    }
    return {
      status: "completed",
      mediaUrl: await getPrivateStudioMediaUrl(db, ownedJob.storage_path),
    };
  }
  if (ownedJob.status === "failed") {
    const { data: sourceJob, error: sourceError } = await db
      .from("studio_jobs")
      .select("cinema_bible_id,status")
      .eq("id", ownedJob.studio_job_id)
      .eq("user_id", userId)
      .maybeSingle();
    if (sourceError) throw new Error("Failed Cinema source job could not be checked");
    let sourceJobStatus = sourceJob?.status;
    if (sourceJob?.cinema_bible_id && sourceJobStatus === "running") {
      const { data: failedJob, error: updateError } = await db
        .from("studio_jobs")
        .update({
          status: "failed",
          error:
            "Provider reported that the scene render failed; customer credits and contracted usage require reconciliation.",
          updated_at: new Date().toISOString(),
        })
        .eq("id", ownedJob.studio_job_id)
        .eq("user_id", userId)
        .eq("status", "running")
        .select("id")
        .maybeSingle();
      if (updateError || !failedJob)
        throw new Error("Failed Cinema job status requires reconciliation");
      sourceJobStatus = "failed";
    }
    if (sourceJob?.cinema_bible_id && sourceJobStatus === "failed") {
      const [usageResult, refundResult] = await Promise.all([
        db.rpc("release_customer_service_usage", {
          p_user: userId,
          p_idempotency: "cinema-render:" + String(ownedJob.studio_job_id),
        }),
        db.rpc("refund_studio_credits", {
          p_user: userId,
          p_job: String(ownedJob.studio_job_id),
        }),
      ]);
      if (usageResult.error || refundResult.error || refundResult.data !== true)
        throw new Error("Failed Cinema media requires credit/usage reconciliation");
    }
    return { status: "failed", mediaUrl: null };
  }

  let status: "completed" | "failed" | "processing" = "processing";
  let providerUrl: string | null = null;

  if (input.provider === "ltx_studio") {
    const raw: unknown = await getLtxGenerationStatus(input.jobId);
    const record =
      raw !== null && typeof raw === "object" && !Array.isArray(raw)
        ? Object.fromEntries(Object.entries(raw))
        : {};
    status = normalizeProviderStatus(record["status"]);
    providerUrl = typeof record["video_url"] === "string" ? record["video_url"] : null;
  } else {
    const rawStatus: unknown = await getFalRequestStatus(input.modelId, input.jobId);
    const record =
      rawStatus !== null && typeof rawStatus === "object" && !Array.isArray(rawStatus)
        ? Object.fromEntries(Object.entries(rawStatus))
        : {};
    status = normalizeProviderStatus(record["status"]);
    if (status === "completed") {
      const rawResult: unknown = await getFalRequestResult(input.modelId, input.jobId);
      const result =
        rawResult !== null && typeof rawResult === "object" && !Array.isArray(rawResult)
          ? Object.fromEntries(Object.entries(rawResult))
          : {};
      const images = Array.isArray(result["images"]) ? result["images"] : [];
      const first =
        images[0] !== null && typeof images[0] === "object" && !Array.isArray(images[0])
          ? Object.fromEntries(Object.entries(images[0]))
          : {};
      providerUrl = typeof first["url"] === "string" ? first["url"] : null;
    }
  }

  if (status === "failed") {
    const { error } = await db
      .from("studio_media_jobs")
      .update({
        status: "failed",
        error_code: "provider_render_failed",
      })
      .eq("user_id", userId)
      .eq("provider", input.provider)
      .eq("provider_job_id", input.jobId)
      .eq("model_id", input.modelId)
      .neq("status", "completed");
    if (error) throw new Error("Could not save provider failure state");
    const { data: job } = await db
      .from("studio_jobs")
      .select("cinema_bible_id")
      .eq("id", ownedJob.studio_job_id)
      .eq("user_id", userId)
      .maybeSingle();
    if (job?.cinema_bible_id) {
      const { data: failedJob, error: jobError } = await db
        .from("studio_jobs")
        .update({
          status: "failed",
          error:
            "Provider reported that the scene render failed; customer credits and contracted usage require reconciliation.",
          updated_at: new Date().toISOString(),
        })
        .eq("id", ownedJob.studio_job_id)
        .eq("user_id", userId)
        .eq("status", "running")
        .select("id")
        .maybeSingle();
      if (jobError)
        throw new Error("Provider failed but Cinema job status requires reconciliation");
      if (failedJob) {
        const [usageResult, refundResult] = await Promise.all([
          db.rpc("release_customer_service_usage", {
            p_user: userId,
            p_idempotency: "cinema-render:" + String(ownedJob.studio_job_id),
          }),
          db.rpc("refund_studio_credits", {
            p_user: userId,
            p_job: String(ownedJob.studio_job_id),
          }),
        ]);
        if (usageResult.error || refundResult.error || refundResult.data !== true)
          throw new Error("Provider failed but Cinema credit/usage reconciliation is incomplete");
      }
    }
    return { status, mediaUrl: null };
  }

  if (status !== "completed" || !providerUrl) {
    const { error } = await db
      .from("studio_media_jobs")
      .update({
        status: "processing",
      })
      .eq("user_id", userId)
      .eq("provider", input.provider)
      .eq("provider_job_id", input.jobId)
      .eq("model_id", input.modelId);
    if (error) throw new Error("Could not update provider render status");
    return { status: status === "completed" ? "result_unavailable" : status, mediaUrl: null };
  }

  const persisted = await persistStudioProviderMedia({
    db,
    userId,
    provider: input.provider,
    providerJobId: input.jobId,
    modelId: input.modelId,
    studioJobId: String(ownedJob.studio_job_id),
    url: providerUrl,
  });
  const { data: job, error: jobReadError } = await db
    .from("studio_jobs")
    .select("cinema_bible_id")
    .eq("id", ownedJob.studio_job_id)
    .eq("user_id", userId)
    .maybeSingle();
  if (jobReadError || !job)
    throw new Error("Private media saved but its source job is unavailable");
  if (job.cinema_bible_id) {
    const [{ error: jobError }, { error: usageError }] = await Promise.all([
      db
        .from("studio_jobs")
        .update({
          status: "succeeded",
          error: null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", ownedJob.studio_job_id)
        .eq("user_id", userId),
      db.rpc("confirm_customer_service_usage", {
        p_user: userId,
        p_idempotency: "cinema-render:" + String(ownedJob.studio_job_id),
      }),
    ]);
    if (jobError || usageError)
      throw new Error("Private media saved but Cinema completion requires reconciliation");
  }
  return { status: persisted.status, mediaUrl: persisted.mediaUrl };
}
