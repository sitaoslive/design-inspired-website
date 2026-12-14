import type { SupabaseClient } from "@supabase/supabase-js";

type Provider = "ltx_studio" | "fal_ai";
type MediaFormat = { extension: string; type: "image" | "video" };

const mediaFormats: Record<string, MediaFormat> = {
  "image/png": { extension: "png", type: "image" },
  "image/jpeg": { extension: "jpg", type: "image" },
  "image/webp": { extension: "webp", type: "image" },
  "video/mp4": { extension: "mp4", type: "video" },
  "video/webm": { extension: "webm", type: "video" },
};

export function isAllowedProviderMediaUrl(rawUrl: string, provider: Provider): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (
    parsed.protocol !== "https:" ||
    parsed.username ||
    parsed.password ||
    (parsed.port !== "" && parsed.port !== "443") ||
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.includes(":") ||
    /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)
  )
    return false;

  const configured = (process.env["STUDIO_MEDIA_ALLOWED_HOSTS"] ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase().replace(/^\*\./, "").replace(/\.$/, ""))
    .filter(Boolean);
  const providerHosts = provider === "fal_ai" ? ["fal.media"] : ["ltx.studio"];
  return [...providerHosts, ...configured].some(
    (domain) => host === domain || host.endsWith("." + domain),
  );
}

export function hasValidMediaSignature(bytes: Uint8Array, contentType: string): boolean {
  const byte = (index: number) => bytes[index] ?? -1;
  if (contentType === "image/png")
    return byte(0) === 0x89 && byte(1) === 0x50 && byte(2) === 0x4e && byte(3) === 0x47;
  if (contentType === "image/jpeg") return byte(0) === 0xff && byte(1) === 0xd8 && byte(2) === 0xff;
  if (contentType === "image/webp")
    return (
      byte(0) === 0x52 &&
      byte(1) === 0x49 &&
      byte(2) === 0x46 &&
      byte(3) === 0x46 &&
      byte(8) === 0x57 &&
      byte(9) === 0x45 &&
      byte(10) === 0x42 &&
      byte(11) === 0x50
    );
  if (contentType === "video/mp4")
    return byte(4) === 0x66 && byte(5) === 0x74 && byte(6) === 0x79 && byte(7) === 0x70;
  if (contentType === "video/webm")
    return byte(0) === 0x1a && byte(1) === 0x45 && byte(2) === 0xdf && byte(3) === 0xa3;
  return false;
}

async function readBoundedBody(response: Response, maxBytes: number): Promise<Uint8Array> {
  const declaredLength = Number(response.headers.get("content-length") ?? 0);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes)
    throw new Error("Provider media exceeds the allowed file size");
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Provider returned an empty media stream");
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error("Provider media exceeds the allowed file size");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (!total) throw new Error("Provider returned an empty media file");
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

async function createPrivateMediaUrl(db: SupabaseClient, path: string) {
  const { data, error } = await db.storage.from("customer-assets").createSignedUrl(path, 3600);
  if (error || !data?.signedUrl) throw new Error("Private media link could not be created");
  return data.signedUrl;
}

export async function persistStudioProviderMedia(params: {
  db: SupabaseClient;
  userId: string;
  provider: Provider;
  providerJobId: string;
  modelId: string;
  studioJobId: string;
  url: string;
}): Promise<{ status: "completed"; mediaUrl: string; storagePath: string }> {
  if (!isAllowedProviderMediaUrl(params.url, params.provider))
    throw new Error(
      "Provider media host is not allowlisted. Add only a verified CDN hostname to STUDIO_MEDIA_ALLOWED_HOSTS.",
    );

  const response = await fetch(params.url, {
    method: "GET",
    redirect: "error",
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error("Provider media download failed");

  const rawContentType = (response.headers.get("content-type") ?? "").split(";")[0] ?? "";
  const contentType = rawContentType.trim().toLowerCase();
  const format = mediaFormats[contentType];
  if (!format) throw new Error("Provider returned an unsupported media type");
  if (params.provider === "ltx_studio" && format.type !== "video")
    throw new Error("LTX returned a non-video asset");
  if (params.provider === "fal_ai" && format.type !== "image")
    throw new Error("fal.ai returned a non-image asset");

  const maxBytes = format.type === "video" ? 100 * 1024 * 1024 : 25 * 1024 * 1024;
  const bytes = await readBoundedBody(response, maxBytes);
  if (!hasValidMediaSignature(bytes, contentType))
    throw new Error("Provider media did not match its declared file type");

  const safeUserId = params.userId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80);
  const safeJobId = params.providerJobId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80);
  const safeStudioJobId = params.studioJobId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80);
  if (!safeUserId || !safeJobId || !safeStudioJobId)
    throw new Error("Invalid media ownership identifier");
  const storagePath =
    safeUserId +
    "/studio/" +
    safeStudioJobId +
    "/" +
    params.provider +
    "-" +
    safeJobId +
    "." +
    format.extension;

  const { error: uploadError } = await params.db.storage
    .from("customer-assets")
    .upload(storagePath, bytes, {
      contentType,
      upsert: true,
      cacheControl: "3600",
    });
  if (uploadError) throw new Error("Completed media could not be saved to private storage");

  const { data: job, error: jobReadError } = await params.db
    .from("studio_jobs")
    .select("project_id,brand_id,studio,cinema_scene_number")
    .eq("id", params.studioJobId)
    .eq("user_id", params.userId)
    .maybeSingle();
  if (jobReadError || !job)
    throw new Error("Private media was stored but its source job is unavailable");

  const { data: existingAsset, error: assetReadError } = await params.db
    .from("studio_assets")
    .select("id")
    .eq("user_id", params.userId)
    .eq("job_id", params.studioJobId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (assetReadError) throw new Error("Could not verify the customer asset record");

  if (existingAsset) {
    const { data: updated, error } = await params.db
      .from("studio_assets")
      .update({ storage_path: storagePath, asset_type: format.type })
      .eq("id", existingAsset.id)
      .eq("user_id", params.userId)
      .select("id")
      .maybeSingle();
    if (error || !updated)
      throw new Error(
        "Private media was stored but the customer asset record could not be updated",
      );
  } else {
    const { error } = await params.db.from("studio_assets").insert({
      user_id: params.userId,
      project_id: job.project_id ?? null,
      brand_id: job.brand_id ?? null,
      job_id: params.studioJobId,
      studio: String(job.studio),
      title: job.cinema_scene_number
        ? "Cinema Scene " + String(Number(job.cinema_scene_number))
        : "Generated media",
      asset_type: format.type,
      storage_path: storagePath,
    });
    if (error)
      throw new Error("Private media was stored but its asset record could not be created");
  }

  const [jobUpdate, mediaUpdate] = await Promise.all([
    params.db
      .from("studio_jobs")
      .update({
        output_url: storagePath,
        updated_at: new Date().toISOString(),
      })
      .eq("id", params.studioJobId)
      .eq("user_id", params.userId)
      .select("id")
      .maybeSingle(),
    params.db
      .from("studio_media_jobs")
      .update({
        status: "completed",
        storage_path: storagePath,
        media_type: contentType,
        size_bytes: bytes.byteLength,
        completed_at: new Date().toISOString(),
        error_code: null,
      })
      .eq("user_id", params.userId)
      .eq("provider", params.provider)
      .eq("provider_job_id", params.providerJobId)
      .eq("model_id", params.modelId)
      .eq("studio_job_id", params.studioJobId)
      .select("id")
      .maybeSingle(),
  ]);
  if (jobUpdate.error || !jobUpdate.data || mediaUpdate.error || !mediaUpdate.data)
    throw new Error("Private media saved but job metadata requires reconciliation");

  return {
    status: "completed",
    mediaUrl: await createPrivateMediaUrl(params.db, storagePath),
    storagePath,
  };
}

export async function getPrivateStudioMediaUrl(db: SupabaseClient, path: string) {
  return createPrivateMediaUrl(db, path);
}
