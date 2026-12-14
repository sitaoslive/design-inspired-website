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

export async function regenerateCustomerBibleScene(input: {
  bibleId: string;
  sceneNumber: number;
  feedback: string;
}) {
  const userId = await requireCustomerUserId();
  const db = getConsoleAdminClient();
  await requireCinemaAccess(db, userId);
  return regenerateSingleBibleScene({
    db,
    userId,
    bibleId: input.bibleId,
    sceneNumber: input.sceneNumber,
    feedback: input.feedback,
  });
}

export async function deleteCustomerAsset(assetId: string): Promise<{ ok: boolean }> {
  const userId = await requireCustomerUserId();
  const db = getConsoleAdminClient();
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

export async function pollStudioMediaJob(input: {
  provider: "ltx_studio" | "fal_ai";
  jobId: string;
  modelId: string;
}): Promise<{ status: string; mediaUrl: string | null }> {
  return pollOwnedStudioMediaJob(input, await requireCustomerUserId());
}

export async function pollOwnedStudioMediaJob(
  input: {
    provider: "ltx_studio" | "fal_ai";
    jobId: string;
    modelId: string;
  },
  userId: string,
): Promise<{ status: string; mediaUrl: string | null }> {
  const db = getConsoleAdminClient();
  const { data: ownedJob, error: ownershipError } = await db
    .from("studio_media_jobs")
    .select("provider_job_id,studio_job_id")
    .eq("user_id", userId)
    .eq("provider", input.provider)
    .eq("provider_job_id", input.jobId)
    .eq("model_id", input.modelId)
    .maybeSingle();
  if (ownershipError || !ownedJob) throw new Error("Media job unavailable");

  async function persistMedia(status: string, url: string | null) {
    if (!url) return { status, mediaUrl: null };
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password)
      throw new Error("Invalid provider media URL");
    const { data, error } = await db
      .from("studio_jobs")
      .update({ output_url: url, updated_at: new Date().toISOString() })
      .eq("id", ownedJob!.studio_job_id)
      .eq("user_id", userId)
      .select("id")
      .maybeSingle();
    if (error || !data) throw new Error("Unable to save provider output");
    return { status, mediaUrl: url };
  }

  if (input.provider === "ltx_studio") {
    const raw: unknown = await getLtxGenerationStatus(input.jobId);
    const status =
      typeof raw === "object" && raw !== null && "status" in raw && typeof raw.status === "string"
        ? raw.status
        : "processing";
    const mediaUrl =
      typeof raw === "object" &&
      raw !== null &&
      "video_url" in raw &&
      typeof raw.video_url === "string"
        ? raw.video_url
        : null;
    return persistMedia(status, mediaUrl);
  }

  const st: unknown = await getFalRequestStatus(input.modelId, input.jobId);
  const status =
    typeof st === "object" && st !== null && "status" in st && typeof st.status === "string"
      ? st.status
      : "IN_PROGRESS";
  if (status === "COMPLETED") {
    const res: unknown = await getFalRequestResult(input.modelId, input.jobId);
    if (
      typeof res === "object" &&
      res !== null &&
      "images" in res &&
      Array.isArray(res.images) &&
      res.images[0] &&
      typeof res.images[0] === "object" &&
      "url" in res.images[0] &&
      typeof res.images[0].url === "string"
    ) {
      return persistMedia("COMPLETED", res.images[0].url);
    }
  }
  return { status, mediaUrl: null };
}
