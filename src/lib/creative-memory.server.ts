import type { SupabaseClient } from "@supabase/supabase-js";
import { requireBrandCustomer } from "./customer-brands.server";
export async function getCreativeMemory(
  db: SupabaseClient,
  userId: string,
  brandId: string | null,
  projectId: string | null,
  allowBrand: boolean,
) {
  const base = () => {
    const q = db
      .from("studio_assets")
      .select("id,title,studio,creative_feedback")
      .eq("user_id", userId)
      .eq("review_status", "approved");
    return brandId ? q.eq("brand_id", brandId) : q.is("brand_id", null);
  };
  const projectQuery = base().eq("reuse_scope", "project");
  const [project, brand] = await Promise.all([
    (projectId ? projectQuery.eq("project_id", projectId) : projectQuery.is("project_id", null))
      .order("created_at", { ascending: false })
      .limit(3),
    allowBrand
      ? base().eq("reuse_scope", "brand").order("created_at", { ascending: false }).limit(3)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (project.error || brand.error) throw new Error("Could not verify approved creative memory");
  return [...(project.data ?? []), ...(brand.data ?? [])].map((a) => ({
    assetId: String(a.id),
    studio: String(a.studio),
    title: String(a.title),
    confirmedPreference: String(a.creative_feedback),
  }));
}
export async function saveAssetReview(input: {
  assetId: string;
  revision: number;
  status: "approved" | "rejected" | "unreviewed";
  scope: "none" | "project" | "brand";
  feedback: string;
}) {
  const { db, userId } = await requireBrandCustomer();
  const { data, error } = await db.rpc("review_studio_asset", {
    p_user: userId,
    p_asset: input.assetId,
    p_revision: input.revision,
    p_status: input.status,
    p_scope: input.scope,
    p_feedback: input.feedback,
  });
  if (error || !Number.isInteger(data))
    throw new Error(
      error?.message.includes("review_changed")
        ? "Review changed. Refresh before saving."
        : error?.message.includes("brand_scope_unavailable")
          ? "This project is not linked to a matching brand. Use project-only memory."
          : "Review could not be saved.",
    );
  return { revision: Number(data) };
}
