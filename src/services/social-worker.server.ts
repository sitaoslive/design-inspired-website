import { z } from "zod";
import { socialDraftSchema } from "@/domain/social-post";
import { getConsoleAdminClient } from "./supabase-console.server";
import {
  advanceInstagramContainer,
  createInstagramContainer,
  uploadYoutubeVideo,
} from "./social-provider.server";

export async function runSocialWorkerTick() {
  if (process.env["TRINITY_SOCIAL_WORKER_ENABLED"] !== "true")
    return { enabled: false, processed: 0 };
  const owner = process.env["TRINITY_PLATFORM_OWNER_USER_ID"];
  if (!owner) throw new Error("Social worker owner missing");
  const db = getConsoleAdminClient();
  const claim = await db.rpc("claim_trinity_social", { p_owner: owner });
  if (claim.error) throw new Error("Social queue unavailable");
  if (!claim.data) return { enabled: true, processed: 0 };
  const row = z
    .object({
      id: z.string().uuid(),
      token: z.string().uuid(),
      channel: z.string(),
      account_id: z.string().min(1),
      title: z.string(),
      caption: z.string(),
      asset_url: z.string(),
      campaign: z.string(),
      privacy: z.string(),
      made_for_kids: z.boolean(),
      synthetic_media: z.boolean(),
      scheduled_for: z.string(),
      provider_container_id: z.string().nullable(),
    })
    .parse(claim.data);
  let status: "waiting" | "posted" | "review" = "review";
  let container = row.provider_container_id;
  let provider: string | null = null;
  let error: string | null = null;
  try {
    const post = socialDraftSchema.parse({
      channel: row.channel,
      title: row.title,
      caption: row.caption,
      assetUrl: row.asset_url,
      campaign: row.campaign,
      privacy: row.privacy,
      madeForKids: row.made_for_kids,
      syntheticMedia: row.synthetic_media,
      scheduledFor: new Date(row.scheduled_for).toISOString(),
    });
    if (post.channel === "instagram") {
      if (!container) {
        container = await createInstagramContainer(post, row.account_id);
        status = "waiting";
      } else {
        const outcome = await advanceInstagramContainer(container, row.account_id);
        status = outcome.state;
        if (outcome.state === "posted") provider = outcome.providerId;
      }
    } else {
      provider = await uploadYoutubeVideo(post, row.account_id);
      status = "posted";
    }
  } catch {
    error = "provider_outcome_requires_review";
  }
  const saved = await db.rpc("finish_trinity_social", {
    p_id: row.id,
    p_token: row.token,
    p_status: status,
    p_container: container,
    p_provider: provider,
    p_error: error,
  });
  if (saved.error || saved.data !== true)
    throw new Error("Publication outcome requires reconciliation");
  return { enabled: true, processed: 1, status };
}
