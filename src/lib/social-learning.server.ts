import type { SupabaseClient } from "@supabase/supabase-js";
import { instagramPlanSchema, instagramStateSchema } from "@/domain/instagram-publication";
import { socialLearningContext, type ObservedCreative } from "@/domain/social-learning";
import { instagramConfiguration } from "@/services/instagram-platform.server";

export async function readSocialLearningContext(
  db: SupabaseClient,
  workspaceId: string,
  userId: string,
) {
  const cfg = instagramConfiguration();
  if (!cfg.owner || !cfg.workspace || cfg.owner !== userId || cfg.workspace !== workspaceId)
    return "";
  const { data, error } = await db
    .from("studio_jobs")
    .select("prompt,output_text")
    .eq("user_id", userId)
    .eq("studio", "Instagram Publisher")
    .eq("status", "succeeded")
    .order("created_at", { ascending: false })
    .limit(30);
  if (error) return "Creative performance history temporarily unavailable.";
  const observed: ObservedCreative[] = [];
  for (const row of data ?? []) {
    try {
      const plan = instagramPlanSchema.parse(JSON.parse(String(row.prompt)));
      const state = instagramStateSchema.parse(JSON.parse(String(row.output_text)));
      if (state.phase === "published" && state.mediaId && plan.accountId === cfg.account)
        observed.push({ plan, mediaId: state.mediaId, observations: state.observations });
    } catch {
      /* Ignore incompatible or incomplete history. */
    }
  }
  return socialLearningContext(observed);
}
