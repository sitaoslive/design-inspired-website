import { requireCustomerUserId } from "./customer-auth.server";
import { getConsoleAdminClient } from "@/services/supabase-console.server";
import { readCustomerEntitlement } from "./customer-entitlement.server";
import { assertStudioEntitlement } from "@/domain/entitlements";
import { cinemaSceneSchema } from "@/domain/cinema-plan";
import { readProviderRequestId, normalizeProviderObservation } from "@/domain/provider-observation";
import { checkRateLimitEdge } from "@/lib/rate-limit.server";
import { getLtxGenerationStatus, runLtxStudioRender } from "@/services/external-adapters.server";
import { getStudioPrice } from "./studio-prices.server";

export async function requireCinemaAccess(
  db: ReturnType<typeof getConsoleAdminClient>,
  userId: string,
) {
  const { data, error } = await db.rpc("effective_customer_plan", { p_user: userId });
  if (error) throw new Error("Could not verify Cinema access");
  const allowed = assertStudioEntitlement(
    await readCustomerEntitlement(db, typeof data === "string" ? data : "spark"),
    "Cinema Studio",
  );
  if (!allowed.allowed) throw new Error(allowed.reason);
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
    .select("scenes,revision")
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
        .select("studio_job_id")
        .eq("user_id", userId)
        .eq("provider", "ltx_studio")
        .in("studio_job_id", ids)
    : { data: [], error: null };
  if (media.error) throw new Error("Scene request history unavailable");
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
        url:
          typeof j.output_url === "string" && j.output_url.startsWith("https://")
            ? j.output_url
            : null,
        canPoll: j.status === "running" && (media.data ?? []).some((m) => m.studio_job_id === j.id),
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
  const { data: j, error: jobError } = await db
    .from("studio_jobs")
    .select("id,status,cinema_bible_id")
    .eq("id", jobId)
    .eq("user_id", userId)
    .single();
  if (jobError || !j || !j.cinema_bible_id || j.status !== "running")
    throw new Error("No pending scene render");
  const { data: m, error } = await db
    .from("studio_media_jobs")
    .select("provider_job_id")
    .eq("studio_job_id", jobId)
    .eq("user_id", userId)
    .eq("provider", "ltx_studio")
    .maybeSingle();
  if (error || !m) throw new Error("No saved provider request; contact support");
  if (!(await checkRateLimitEdge(db, "cinema-poll:" + jobId, 3)).allowed)
    throw new Error("Please wait before refreshing");
  const observation = normalizeProviderObservation(
    await getLtxGenerationStatus(String(m.provider_job_id)),
  );
  if (observation.state === "result_available" || observation.state === "provider_failed") {
    const success = observation.state === "result_available";
    const { data: saved, error: saveError } = await db
      .from("studio_jobs")
      .update({
        status: success ? "succeeded" : "failed",
        output_url: observation.resultUrl,
        error: success ? null : "Provider reported failure; actual cost requires reconciliation.",
        updated_at: new Date().toISOString(),
      })
      .eq("id", jobId)
      .eq("user_id", userId)
      .eq("status", "running")
      .select("id")
      .maybeSingle();
    if (saveError || !saved)
      throw new Error("Could not save provider result. Refresh before retrying.");
  }
  return observation;
}
