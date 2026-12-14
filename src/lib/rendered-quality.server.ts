import { trustedFalMediaUrl } from "@/domain/social-video-master";
import { getConsoleAdminClient } from "@/services/supabase-console.server";
import { requireCustomerUserId } from "./customer-auth.server";
import { executeNeokensChat } from "@/services/neokens.server";
import {
  accountSocialMediaSpend,
  reserveSocialMediaSpend,
} from "@/services/social-media-budget.server";
import { SOCIAL_IMAGE_MODEL, socialImageJobId } from "@/domain/social-image-render";
import {
  assessRenderedQuality,
  VISION_INSTRUCTIONS,
  VISION_RUBRIC_VERSION,
} from "@/domain/rendered-quality";

export async function inspectOwnedRenderedImage(renderId: string) {
  return inspectRenderedImageForUser(renderId, await requireCustomerUserId());
}

export async function inspectRenderedImageForUser(renderId: string, userId: string) {
  const db = getConsoleAdminClient();
  const { data: render, error } = await db
    .from("studio_jobs")
    .select("prompt,output_url,status")
    .eq("id", renderId)
    .eq("user_id", userId)
    .eq("model", SOCIAL_IMAGE_MODEL)
    .maybeSingle();
  if (error || render?.status !== "succeeded" || !render.output_url)
    throw new Error("Completed owned image required");
  const url = new URL(String(render.output_url));
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    !url.hostname.endsWith(".fal.media")
  )
    throw new Error("Invalid rendered image host");
  return inspectRenderedSamples({
    renderId,
    userId,
    urls: [url.href],
    prompt: String(render.prompt),
    kind: "image",
  });
}

export async function inspectRenderedSamples(input: {
  renderId: string;
  userId: string;
  urls: string[];
  prompt: string;
  kind: "image" | "picture";
}) {
  const userId = input.userId;
  const urls = input.urls.map(trustedFalMediaUrl);
  if (urls.length !== (input.kind === "picture" ? 3 : 1))
    throw new Error("Unexpected frame sample count");
  const db = getConsoleAdminClient();
  if (process.env["TRINITY_RENDER_VISION_ENABLED"] !== "true")
    throw new Error("Rendered image inspection is disabled");
  const model = process.env["TRINITY_RENDER_VISION_MODEL"];
  const cents = Number(process.env["TRINITY_RENDER_VISION_MAX_CENTS"]);
  const workspace = process.env["TRINITY_SOCIAL_BILLING_WORKSPACE_ID"];
  if (!model || !workspace || !Number.isSafeInteger(cents) || cents <= 0)
    throw new Error("Vision model and cost ceiling required");
  const { data: allowed, error: registryError } = await db
    .from("ai_model_registry")
    .select(
      "model_id,designation,input_price_per_1m_cents,output_price_per_1m_cents,last_pricing_verified_at",
    )
    .eq("workspace_id", workspace)
    .eq("provider", "neokens")
    .eq("model_id", model)
    .eq("supports_image", true)
    .eq("available", true)
    .eq("enabled", true)
    .maybeSingle();
  if (
    registryError ||
    !allowed ||
    allowed.designation === "restricted" ||
    !allowed.last_pricing_verified_at ||
    allowed.input_price_per_1m_cents == null ||
    allowed.output_price_per_1m_cents == null
  )
    throw new Error("Verified priced vision model required");
  const id = await socialImageJobId({
    userId,
    assetId: input.renderId,
    revision: 1,
    assetIndex: 0,
    key: VISION_RUBRIC_VERSION + ":" + model + ":" + input.kind,
    prompt: JSON.stringify(urls),
  });
  const existing = await db
    .from("studio_jobs")
    .select("status,output_text")
    .eq("id", id)
    .eq("user_id", userId)
    .maybeSingle();
  if (existing.error) throw new Error("Inspection history unavailable");
  if (existing.data) {
    if (existing.data.status === "succeeded")
      return assessRenderedQuality(JSON.parse(String(existing.data.output_text)));
    throw new Error("Inspection already in progress or requires reconciliation");
  }
  const inserted = await db.from("studio_jobs").insert({
    id,
    user_id: userId,
    studio: "Social Visual QA",
    prompt: "Rendered visual quality inspection: " + input.renderId,
    provider: "neokens",
    model,
    status: "running",
    estimated_credits: 0,
  });
  if (inserted.error) throw new Error("Inspection already claimed or unavailable");
  try {
    const reservation = await reserveSocialMediaSpend(db, cents);
    const response = await executeNeokensChat({
      model,
      systemInstructions:
        VISION_INSTRUCTIONS +
        (input.kind === "picture"
          ? "\nThese are actual first, middle and last frames of the assembled picture. Review sampled fidelity and visual defects only; do not assert motion, audio, complete continuity, rights or final approval."
          : ""),
      userPrompt: input.prompt.slice(0, 6000),
      imageUrls: urls,
      maxOutputTokens: 1500,
    });
    await accountSocialMediaSpend(db, reservation, {
      jobId: id,
      userId,
      model,
      provider: "neokens",
      inputTokens: response.inputTokens,
      outputTokens: response.outputTokens,
      cachedTokens: response.cachedTokens,
    });
    const result = assessRenderedQuality(JSON.parse(response.text));
    const saved = await db
      .from("studio_jobs")
      .update({
        status: "succeeded",
        output_text: JSON.stringify(result.report),
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .eq("user_id", userId);
    if (saved.error) throw new Error("Inspection persistence unavailable");
    return result;
  } catch (cause) {
    await db
      .from("studio_jobs")
      .update({
        status: "failed",
        error: "Inspection requires reconciliation; do not automatically repeat paid requests",
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .eq("user_id", userId);
    throw new Error("Visual inspection unavailable or inconclusive", { cause });
  }
}
