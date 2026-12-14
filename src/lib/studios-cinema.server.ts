import { checkRateLimitEdge } from "@/lib/rate-limit.server";
import { cinemaSceneSchema } from "@/domain/cinema-plan";
import {
  visualProfileSchema,
  type VisualProfile,
  semanticReferenceSchema,
  type SemanticReference,
} from "@/domain/visual-reference";
import { requireCustomerUserId } from "./customer-brands.server";
import { readCustomerEntitlement } from "./customer-entitlement.server";
import { readProviderRequestId, normalizeProviderObservation } from "@/domain/provider-observation";
import { assertStudioEntitlement } from "@/domain/entitlements";
import { getConsoleAdminClient } from "@/services/supabase-console.server";
import { getLtxGenerationStatus, runLtxStudioRender } from "@/services/external-adapters.server";
import { getStudioPrice } from "./studio-prices.server";

const ALLOWED_BRAND_MIME = new Set(["image/png", "image/jpeg", "image/webp", "application/pdf"]);

export async function uploadBrandMaterial(input: {
  fileName: string;
  mimeType: string;
  base64Data: string;
  brandId?: string | undefined;
  visualProfile?: VisualProfile | undefined;
}): Promise<{ ok: boolean; path: string; note: string; profileId?: string }> {
  const userId = await requireCustomerUserId();
  if (!ALLOWED_BRAND_MIME.has(input.mimeType)) {
    throw new Error("Unsupported file type. Upload PNG, JPG, WEBP, or PDF.");
  }
  if (
    input.base64Data.length > 6990508 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(input.base64Data) ||
    input.base64Data.length % 4 !== 0
  ) {
    throw new Error("Invalid file data or file exceeds 5 MB");
  }
  const bytes = Buffer.from(input.base64Data, "base64");
  if (bytes.byteLength === 0 || bytes.byteLength > 5 * 1024 * 1024) {
    throw new Error("File size must be between 1 byte and 5 MB.");
  }

  const matches =
    input.mimeType === "image/png"
      ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      : input.mimeType === "image/jpeg"
        ? bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]))
        : input.mimeType === "image/webp"
          ? bytes.subarray(0, 4).toString() === "RIFF" && bytes.subarray(8, 12).toString() === "WEBP"
          : bytes.subarray(0, 5).toString() === "%PDF-";
  if (!matches) throw new Error("File contents do not match the selected file type");
  const safeName = input.fileName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80);
  const db = getConsoleAdminClient();
  if (input.brandId) {
    const { data, error } = await db
      .from("customer_brands")
      .select("id")
      .eq("id", input.brandId)
      .eq("user_id", userId)
      .single();
    if (error || !data) throw new Error("Brand unavailable");
  }
  const storagePath = `${userId}/${input.brandId ?? "primary"}/${crypto.randomUUID()}_${safeName}`;

  const { error } = await db.storage
    .from("brand-materials")
    .upload(storagePath, bytes, { contentType: input.mimeType, upsert: false });

  if (error) {
    throw new Error(
      "File could not be saved to private storage. Check brand-materials bucket configuration.",
    );
  }

  let profileId: string | undefined;
  if (input.visualProfile && input.mimeType.startsWith("image/")) {
    const profile = visualProfileSchema.parse(input.visualProfile);
    const { data: saved, error: profileError } = await db
      .from("brand_reference_profiles")
      .insert({
        user_id: userId,
        brand_id: input.brandId ?? null,
        storage_path: storagePath,
        file_name: safeName,
        width: profile.width,
        height: profile.height,
        palette: profile.palette,
        brightness: profile.brightness,
      })
      .select("id")
      .single();
    if (profileError || !saved) {
      return {
        ok: true,
        path: storagePath,
        note: "File saved privately, but visual profile was not recorded. Check migration 0023.",
      };
    }
    profileId = String(saved.id);
  }
  return {
    ok: true,
    path: storagePath,
    note: `Uploaded ${safeName} to private Brand DNA storage.`,
    ...(profileId ? { profileId } : {}),
  };
}

export async function listBrandMaterials(brandId?: string) {
  const userId = await requireCustomerUserId();
  const db = getConsoleAdminClient();
  if (brandId) {
    const { data, error } = await db
      .from("customer_brands")
      .select("id")
      .eq("id", brandId)
      .eq("user_id", userId)
      .single();
    if (error || !data) throw new Error("Brand unavailable");
  }
  const folders = brandId ? [userId + "/" + brandId] : [userId + "/primary", userId];
  const owned = db
    .from("brand_reference_profiles")
    .select("id,storage_path,width,height,palette,brightness,semantic_analysis,analysis_status,use_in_context")
    .eq("user_id", userId);
  const { data: profiles, error: profileError } = await (brandId
    ? owned.eq("brand_id", brandId)
    : owned.is("brand_id", null));
  if (profileError) throw new Error("Reference profiles unavailable. Check migration 0023.");
  const result: {
    name: string;
    url: string;
    path: string;
    isImage: boolean;
    profile:
      | (VisualProfile & {
          id: string;
          semantic: SemanticReference | null;
          analysisStatus: string;
          useInContext: boolean;
        })
      | null;
  }[] = [];
  for (const folder of folders) {
    const { data, error } = await db.storage
      .from("brand-materials")
      .list(folder, { limit: 100, sortBy: { column: "name", order: "asc" } });
    if (error) throw new Error("Brand materials unavailable");
    for (const file of data ?? []) {
      if (!file.id || !file.name || file.name.includes("/")) continue;
      const { data: link, error: linkError } = await db.storage
        .from("brand-materials")
        .createSignedUrl(folder + "/" + file.name, 300);
      if (linkError || !link?.signedUrl) throw new Error("Could not prepare private file access");
      const row = profiles?.find((p) => p.storage_path === folder + "/" + file.name);
      result.push({
        name: file.name.replace(/^[a-f0-9-]{36}_|^\d+_/, ""),
        url: link.signedUrl,
        path: folder + "/" + file.name,
        isImage:
          /\.(png|jpe?g|webp)$/i.test(file.name) ||
          ["image/png", "image/jpeg", "image/webp"].includes(String(file.metadata?.["mimetype"])),
        profile: row
          ? {
              ...visualProfileSchema.parse(row),
              id: String(row.id),
              semantic: row.semantic_analysis ? semanticReferenceSchema.parse(row.semantic_analysis) : null,
              analysisStatus: String(row.analysis_status),
              useInContext: row.use_in_context === true,
            }
          : null,
      });
    }
  }
  return result;
}

export async function requireCinemaAccess(db: ReturnType<typeof getConsoleAdminClient>, userId: string) {
  const { data, error } = await db.rpc("effective_customer_plan", { p_user: userId });
  if (error) throw new Error("Could not verify Cinema access");
  const allowed = assertStudioEntitlement(
    await readCustomerEntitlement(db, typeof data === "string" ? data : "spark"),
    "Cinema Studio",
  );
  if (!allowed.allowed) throw new Error(allowed.reason);
}

export async function listCinemaPlans(brandId?: string) {
  const userId = await requireCustomerUserId();
  const db = getConsoleAdminClient();
  await requireCinemaAccess(db, userId);
  const query = db
    .from("video_production_bibles")
    .select("id,title,aspect_ratio,scenes,regeneration_budget,regenerations_used,revision,reference_ids")
    .eq("user_id", userId)
    .order("updated_at", { ascending: false })
    .limit(50);
  const { data, error } = await (brandId ? query.eq("brand_id", brandId) : query.is("brand_id", null));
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
  const userId = await requireCustomerUserId();
  const db = getConsoleAdminClient();
  await requireCinemaAccess(db, userId);
  const { data, error } = await db
    .from("video_production_bibles")
    .select("scenes,revision")
    .eq("id", input.bibleId)
    .eq("user_id", userId)
    .single();
  if (error || !data || Number(data.revision) !== input.revision) {
    throw new Error("Plan changed. Reload before editing.");
  }
  const scenes = cinemaSceneSchema.array().parse(data.scenes);
  const scene = scenes.find((s) => s.sceneNumber === input.sceneNumber);
  if (!scene) throw new Error("Scene unavailable");
  scene.prompt = input.prompt;
  scene.durationSec = input.durationSec;
  scene.status = input.approved ? "approved" : "planned";
  const { data: saved, error: saveError } = await db
    .from("video_production_bibles")
    .update({
      scenes,
      revision: input.revision + 1,
      updated_at: new Date().toISOString(),
    })
    .eq("id", input.bibleId)
    .eq("user_id", userId)
    .eq("revision", input.revision)
    .select("id")
    .maybeSingle();
  if (saveError || !saved) throw new Error("Plan changed. Reload before editing.");
  return { ok: true };
}

export async function listCinemaRenders(bibleId: string) {
  const userId = await requireCustomerUserId();
  const db = getConsoleAdminClient();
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
    .select("id,status,error,output_url,cinema_scene_number,cinema_plan_revision,estimated_credits,created_at,prompt,cinema_render_snapshot")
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
        url: typeof j.output_url === "string" && j.output_url.startsWith("https://") ? j.output_url : null,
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
  const userId = await requireCustomerUserId();
  const db = getConsoleAdminClient();
  await requireCinemaAccess(db, userId);
  if (!process.env["LTX_STUDIO_API_KEY"] || !process.env["LTX_STUDIO_ENDPOINT"]) {
    throw new Error("Cinema render provider is not configured. Ask your studio administrator.");
  }
  if (!(await checkRateLimitEdge(db, "cinema-submit:" + userId, 3)).allowed) {
    throw new Error("Please wait before submitting another scene");
  }
  const { data: p, error } = await db.rpc("prepare_cinema_scene_render", {
    p_user: userId,
    p_bible: input.bibleId,
    p_scene: input.sceneNumber,
    p_revision: input.revision,
    p_expected: input.expectedCredits,
  });
  if (error || !p || typeof p.jobId !== "string") {
    throw new Error(
      error?.message.includes("insufficient_credits")
        ? "Not enough credits for this scene."
        : error?.message.includes("scene_already_submitted")
          ? "This scene version already has a render. Open its history."
          : "Scene not ready. Save and approve the latest storyboard.",
    );
  }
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
    throw new Error("Scene submission needs reconciliation. Check render history before doing anything else.");
  }
}

export async function checkCinemaRender(jobId: string) {
  const userId = await requireCustomerUserId();
  const db = getConsoleAdminClient();
  await requireCinemaAccess(db, userId);
  const { data: j, error: jobError } = await db
    .from("studio_jobs")
    .select("id,status,cinema_bible_id")
    .eq("id", jobId)
    .eq("user_id", userId)
    .single();
  if (jobError || !j || !j.cinema_bible_id || j.status !== "running") {
    throw new Error("No pending scene render");
  }
  const { data: m, error } = await db
    .from("studio_media_jobs")
    .select("provider_job_id")
    .eq("studio_job_id", jobId)
    .eq("user_id", userId)
    .eq("provider", "ltx_studio")
    .maybeSingle();
  if (error || !m) throw new Error("No saved provider request; contact support");
  if (!(await checkRateLimitEdge(db, "cinema-poll:" + jobId, 3)).allowed) {
    throw new Error("Please wait before refreshing");
  }
  const observation = normalizeProviderObservation(await getLtxGenerationStatus(String(m.provider_job_id)));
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
    if (saveError || !saved) throw new Error("Could not save provider result. Refresh before retrying.");
  }
  return observation;
}
