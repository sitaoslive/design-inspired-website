import { requireCustomerUserId } from "./customer-auth.server";
import { getConsoleAdminClient } from "@/services/supabase-console.server";
import { readCustomerEntitlement } from "./customer-entitlement.server";
import { assertStudioEntitlement } from "@/domain/entitlements";
import { cinemaSceneSchema } from "@/domain/cinema-plan";
import { readProviderRequestId, normalizeProviderObservation } from "@/domain/provider-observation";
import { checkRateLimitEdge } from "@/lib/rate-limit.server";
import { getLtxGenerationStatus, runLtxStudioRender } from "@/services/external-adapters.server";
import { getStudioPrice } from "./studio-prices.server";
import { recordCustomerIntelligenceEvent } from "./customer-intelligence.server";
import { hasActiveStudioGrant } from "@/domain/customer-service-entitlements";
import { listCustomerServiceEntitlementsForUser } from "./customer-service-entitlements.server";
import {
  getPrivateStudioMediaUrl,
  persistStudioProviderMedia,
} from "./studio-media-storage.server";

export async function requireCinemaAccess(
  db: ReturnType<typeof getConsoleAdminClient>,
  userId: string,
) {
  const { data, error } = await db.rpc("effective_customer_plan", { p_user: userId });
  if (error) throw new Error("Could not verify Cinema access");
  const entitlement = await readCustomerEntitlement(db, typeof data === "string" ? data : "spark");
  const allowed = assertStudioEntitlement(entitlement, "Cinema Studio");
  if (allowed.allowed) return;
  const grants = await listCustomerServiceEntitlementsForUser(db, userId);
  if (!hasActiveStudioGrant(grants, "Cinema Studio")) throw new Error(allowed.reason);
}
export async function listCinemaPlans(brandId?: string) {
  const userId = await requireCustomerUserId(),
    db = getConsoleAdminClient();
  await requireCinemaAccess(db, userId);
  const query = db
    .from("video_production_bibles")
    .select(
      "id,title,aspect_ratio,scenes,regeneration_budget,regenerations_used,revision,reference_ids",
    )
    .eq("user_id", userId)
    .order("updated_at", { ascending: false })
    .limit(50);
  const { data, error } = await (brandId
    ? query.eq("brand_id", brandId)
    : query.is("brand_id", null));
  if (error) throw new Error("Saved cinema plans unavailable");
  return (data ?? []).map((p) => ({
    id: String(p.id),
    title: String(p.title),
    aspectRatio: String(p.aspect_ratio),
    scenes: cinemaSceneSchema.array().parse(p.scenes),
    regenerationsUsed: Number(p.regenerations_used),
    regenerationBudget: Number(p.regeneration_budget),
    revision: Number(p.revision),
    referenceIds: (Array.isArray(p.reference_ids) ? p.reference_ids : []).map(String),
  }));
}
export async function saveCinemaScene(input: {
  bibleId: string;
  sceneNumber: number;
  revision: number;
  prompt: string;
  durationSec: number;
  approved: boolean;
}) {
  const userId = await requireCustomerUserId(),
    db = getConsoleAdminClient();
  await requireCinemaAccess(db, userId);
  const { data, error } = await db
    .from("video_production_bibles")
    .select("scenes,revision,brand_id")
    .eq("id", input.bibleId)
    .eq("user_id", userId)
    .single();
  if (error || !data || Number(data.revision) !== input.revision)
    throw new Error("Plan changed. Reload before editing.");
  const scenes = cinemaSceneSchema.array().parse(data.scenes),
    scene = scenes.find((s) => s.sceneNumber === input.sceneNumber);
  if (!scene) throw new Error("Scene unavailable");
  scene.prompt = input.prompt;
  scene.durationSec = input.durationSec;
  scene.status = input.approved ? "approved" : "planned";
  const { data: saved, error: saveError } = await db
    .from("video_production_bibles")
    .update({ scenes, revision: input.revision + 1, updated_at: new Date().toISOString() })
    .eq("id", input.bibleId)
    .eq("user_id", userId)
    .eq("revision", input.revision)
    .select("id")
    .maybeSingle();
  if (saveError || !saved) throw new Error("Plan changed. Reload before editing.");
  if (input.approved) {
    try {
      await recordCustomerIntelligenceEvent({
        userId,
        brandId: typeof data.brand_id === "string" ? data.brand_id : null,
        signalType: "plan_approved",
        dimension: "creative",
        signal: {
          sceneNumber: input.sceneNumber,
          durationSec: input.durationSec,
          prompt: input.prompt.slice(0, 1200),
          scope: data.brand_id ? "brand" : "none",
          bibleId: input.bibleId,
        },
        provenance: "customer_confirmed",
        confidence: 1,
      });
    } catch (signalError) {
      console.error(
        "Cinema storyboard approval could not be added to intelligence history",
        signalError,
      );
    }
  }
  return { ok: true };
}

export async function listCinemaRenders(bibleId: string) {
  const userId = await requireCustomerUserId(),
    db = getConsoleAdminClient();
  await requireCinemaAccess(db, userId);
  const { data: b, error: be } = await db
    .from("video_production_bibles")
    .select("id,scenes,aspect_ratio,revision")
    .eq("id", bibleId)
    .eq("user_id", userId)
    .single();
  if (be || !b) throw new Error("Production plan unavailable");
  const { data: jobs, error } = await db
    .from("studio_jobs")
    .select(
      "id,status,error,output_url,cinema_scene_number,cinema_plan_revision,estimated_credits,created_at,prompt,cinema_render_snapshot",
    )
    .eq("cinema_bible_id", bibleId)
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw new Error("Scene render history unavailable");
  const ids = (jobs ?? []).map((j) => String(j.id));
  const media = ids.length
    ? await db
        .from("studio_media_jobs")
        .select("studio_job_id,storage_path,status,provider_job_id,model_id")
        .eq("user_id", userId)
        .eq("provider", "ltx_studio")
        .in("studio_job_id", ids)
    : { data: [], error: null };
  if (media.error) throw new Error("Scene request history unavailable");
  const mediaByJob = new Map<string, { url: string | null; status: string }>();
  await Promise.all(
    (media.data ?? []).map(async (row) => {
      const id = String(row.studio_job_id);
      const url =
        typeof row.storage_path === "string" && row.storage_path
          ? await getPrivateStudioMediaUrl(db, row.storage_path).catch((error: unknown) => {
              console.error("Cinema media URL could not be refreshed", id, error);
              return null;
            })
          : null;
      mediaByJob.set(id, { url, status: String(row.status ?? "submitted") });
    }),
  );
  return {
    renderCredits: await getStudioPrice(db, "Cinema Scene Render"),
    configured: !!process.env["LTX_STUDIO_API_KEY"] && !!process.env["LTX_STUDIO_ENDPOINT"],
    jobs: (jobs ?? []).map((j) => {
      const scene = cinemaSceneSchema
        .array()
        .parse(b.scenes)
        .find((x) => x.sceneNumber === Number(j.cinema_scene_number));
      const snap = j.cinema_render_snapshot;
      const matchesCurrent =
        !!scene &&
        (Number(j.cinema_plan_revision) === Number(b.revision) ||
          (snap
            ? snap.prompt === scene.prompt &&
              Number(snap.durationSec) === scene.durationSec &&
              snap.aspectRatio === b.aspect_ratio
            : j.prompt === scene.prompt));
      return {
        matchesCurrent,
        id: String(j.id),
        sceneNumber: Number(j.cinema_scene_number),
        revision: Number(j.cinema_plan_revision),
        status: String(j.status),
        error: j.error ? String(j.error) : null,
        url: mediaByJob.get(String(j.id))?.url ?? null,
        canPoll:
          j.status === "running" &&
          mediaByJob.has(String(j.id)) &&
          !["completed", "failed"].includes(mediaByJob.get(String(j.id))?.status ?? ""),
        credits: Number(j.estimated_credits),
      };
    }),
  };
}
export async function submitCinemaRender(input: {
  bibleId: string;
  sceneNumber: number;
  revision: number;
  expectedCredits: number;
}) {
  const userId = await requireCustomerUserId(),
    db = getConsoleAdminClient();
  await requireCinemaAccess(db, userId);
  if (!process.env["LTX_STUDIO_API_KEY"] || !process.env["LTX_STUDIO_ENDPOINT"])
    throw new Error("Cinema render provider is not configured. Ask your studio administrator.");
  if (!(await checkRateLimitEdge(db, "cinema-submit:" + userId, 3)).allowed)
    throw new Error("Please wait before submitting another scene");
  const { data: p, error } = await db.rpc("prepare_cinema_scene_render", {
    p_user: userId,
    p_bible: input.bibleId,
    p_scene: input.sceneNumber,
    p_revision: input.revision,
    p_expected: input.expectedCredits,
  });
  if (error || !p || typeof p.jobId !== "string")
    throw new Error(
      error?.message.includes("insufficient_credits")
        ? "Not enough credits for this scene."
        : error?.message.includes("service_allowance_exhausted")
          ? "Your contracted Cinema scene-render allowance is exhausted."
          : error?.message.includes("cinema_access_required")
            ? "Cinema Studio is not included in your plan or an active contracted service."
            : error?.message.includes("credit_price_changed")
              ? "The Cinema credit price changed. Refresh the workspace and try again."
              : error?.message.includes("scene_already_submitted")
                ? "This scene version already has a render. Open its history."
                : "Scene not ready. Save and approve the latest storyboard.",
    );
  const jobId = String(p.jobId);
  try {
    const raw = await runLtxStudioRender({
      prompt: String(p.prompt) + "\nPlanned duration: " + String(p.durationSec) + " seconds.",
      aspect_ratio: String(p.aspectRatio),
    });
    const requestId = readProviderRequestId(raw);
    if (!requestId) throw new Error("Provider returned no recoverable ID");
    const { error: saveError } = await db.from("studio_media_jobs").insert({
      user_id: userId,
      studio_job_id: jobId,
      provider: "ltx_studio",
      provider_job_id: requestId,
      model_id: "ltx-video",
    });
    if (saveError) throw new Error("Submission ownership not saved");
    return { jobId };
  } catch {
    // A transport failure may have submitted a paid render. Do not refund or resubmit automatically.
    await db
      .from("studio_jobs")
      .update({
        error: "Submission outcome uncertain. Contact studio support before retrying.",
        updated_at: new Date().toISOString(),
      })
      .eq("id", jobId)
      .eq("user_id", userId)
      .eq("status", "running");
    throw new Error(
      "Scene submission needs reconciliation. Check render history before doing anything else.",
    );
  }
}
export async function checkCinemaRender(jobId: string) {
  const userId = await requireCustomerUserId(),
    db = getConsoleAdminClient();
  await requireCinemaAccess(db, userId);
  const { data: job, error: jobError } = await db
    .from("studio_jobs")
    .select("id,status,cinema_bible_id")
    .eq("id", jobId)
    .eq("user_id", userId)
    .maybeSingle();
  if (jobError || !job || !job.cinema_bible_id) throw new Error("Scene render unavailable");

  const { data: media, error: mediaError } = await db
    .from("studio_media_jobs")
    .select("provider_job_id,model_id,storage_path,status")
    .eq("studio_job_id", jobId)
    .eq("user_id", userId)
    .eq("provider", "ltx_studio")
    .maybeSingle();
  if (mediaError || !media) throw new Error("No saved provider request; contact support");

  if (typeof media.storage_path === "string" && media.storage_path) {
    const [{ error: jobUpdateError }, { error: usageError }] = await Promise.all([
      db
        .from("studio_jobs")
        .update({
          status: "succeeded",
          error: null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", jobId)
        .eq("user_id", userId),
      db.rpc("confirm_customer_service_usage", {
        p_user: userId,
        p_idempotency: "cinema-render:" + jobId,
      }),
    ]);
    if (jobUpdateError || usageError)
      throw new Error("Completed Cinema media requires usage reconciliation");
    return {
      state: "result_available" as const,
      resultUrl: await getPrivateStudioMediaUrl(db, media.storage_path),
    };
  }
  if (job.status === "failed" || (job.status === "running" && media.status === "failed")) {
    if (job.status === "running") {
      const { data: failedJob, error: jobUpdateError } = await db
        .from("studio_jobs")
        .update({
          status: "failed",
          error:
            "Provider reported that the scene render failed; customer credits and contracted usage require reconciliation.",
          updated_at: new Date().toISOString(),
        })
        .eq("id", jobId)
        .eq("user_id", userId)
        .eq("status", "running")
        .select("id")
        .maybeSingle();
      if (jobUpdateError) throw new Error("Cinema failure state could not be saved");
      if (!failedJob)
        throw new Error("Cinema render changed while reconciling. Refresh render history.");
    }
    const { error: mediaUpdateError } = await db
      .from("studio_media_jobs")
      .update({ status: "failed", error_code: "provider_render_failed" })
      .eq("user_id", userId)
      .eq("studio_job_id", jobId)
      .neq("status", "completed");
    const [usageResult, refundResult] = await Promise.all([
      db.rpc("release_customer_service_usage", {
        p_user: userId,
        p_idempotency: "cinema-render:" + jobId,
      }),
      db.rpc("refund_studio_credits", { p_user: userId, p_job: jobId }),
    ]);
    if (mediaUpdateError || usageResult.error || refundResult.error || refundResult.data !== true)
      throw new Error("Failed Cinema render requires credit/usage reconciliation");
    return { state: "provider_failed" as const };
  }
  if (job.status !== "running") throw new Error("No pending scene render");
  if (!(await checkRateLimitEdge(db, "cinema-poll:" + jobId, 3)).allowed)
    throw new Error("Please wait before refreshing");

  const observation = normalizeProviderObservation(
    await getLtxGenerationStatus(String(media.provider_job_id)),
  );
  if (observation.state === "result_available" && observation.resultUrl) {
    const persisted = await persistStudioProviderMedia({
      db,
      userId,
      provider: "ltx_studio",
      providerJobId: String(media.provider_job_id),
      modelId: String(media.model_id),
      studioJobId: jobId,
      url: observation.resultUrl,
    });
    const [{ error }, { error: usageError }] = await Promise.all([
      db
        .from("studio_jobs")
        .update({
          status: "succeeded",
          error: null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", jobId)
        .eq("user_id", userId),
      db.rpc("confirm_customer_service_usage", {
        p_user: userId,
        p_idempotency: "cinema-render:" + jobId,
      }),
    ]);
    if (error || usageError)
      throw new Error("Private media saved but Cinema completion requires reconciliation");
    return { ...observation, resultUrl: persisted.mediaUrl };
  }

  if (observation.state === "provider_failed") {
    const { data: failedJob, error: jobError } = await db
      .from("studio_jobs")
      .update({
        status: "failed",
        error:
          "Provider reported that the scene render failed; customer credits and contracted usage require reconciliation.",
        updated_at: new Date().toISOString(),
      })
      .eq("id", jobId)
      .eq("user_id", userId)
      .eq("status", "running")
      .select("id")
      .maybeSingle();
    if (jobError) throw new Error("Provider failure could not be fully reconciled");
    if (failedJob) {
      const { error: mediaError } = await db
        .from("studio_media_jobs")
        .update({ status: "failed", error_code: "provider_render_failed" })
        .eq("user_id", userId)
        .eq("studio_job_id", jobId)
        .neq("status", "completed");
      const [usageResult, refundResult] = await Promise.all([
        db.rpc("release_customer_service_usage", {
          p_user: userId,
          p_idempotency: "cinema-render:" + jobId,
        }),
        db.rpc("refund_studio_credits", { p_user: userId, p_job: jobId }),
      ]);
      if (mediaError || usageResult.error || refundResult.error || refundResult.data !== true)
        throw new Error("Provider failure could not be fully reconciled");
    }
    return observation;
  }

  const { error: updateError } = await db
    .from("studio_media_jobs")
    .update({
      status: "processing",
    })
    .eq("user_id", userId)
    .eq("studio_job_id", jobId);
  if (updateError) throw new Error("Could not update scene render status");
  return observation;
}
