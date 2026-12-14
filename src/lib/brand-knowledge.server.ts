import type { SupabaseClient } from "@supabase/supabase-js";
import { requireBrandCustomer } from "./customer-brands.server";
import {
  knowledgeFactsSchema,
  confirmedKnowledgeContext,
  suggestBrandKnowledge,
  type KnowledgeFact,
} from "@/domain/brand-knowledge";
export async function getConfirmedBrandKnowledge(
  db: SupabaseClient,
  userId: string,
  brandId: string | null,
) {
  const { data, error } = await db
    .from("brand_knowledge_versions")
    .select("revision,facts")
    .eq("user_id", userId)
    .eq("brand_key", brandId ?? "primary")
    .order("revision", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error("Brand knowledge unavailable. Check migration 0032.");
  return {
    revision: data ? Number(data.revision) : null,
    context: data ? confirmedKnowledgeContext(knowledgeFactsSchema.parse(data.facts)) : "",
  };
}
export async function getBrandKnowledge(brandId?: string) {
  const { db, userId } = await requireBrandCustomer();
  if (brandId) {
    const { data, error } = await db
      .from("customer_brands")
      .select("id")
      .eq("id", brandId)
      .eq("user_id", userId)
      .single();
    if (error || !data) throw new Error("Brand unavailable");
  }
  const { data, error } = await db
    .from("brand_knowledge_versions")
    .select("revision,facts,created_at")
    .eq("user_id", userId)
    .eq("brand_key", brandId ?? "primary")
    .order("revision", { ascending: false })
    .limit(20);
  if (error) throw new Error("Brand knowledge unavailable. Check migration 0032.");
  return (data ?? []).map((r) => ({
    revision: Number(r.revision),
    facts: knowledgeFactsSchema.parse(r.facts),
    createdAt: String(r.created_at),
  }));
}
export async function saveBrandKnowledge(input: {
  brandId?: string | undefined;
  revision: number;
  facts: KnowledgeFact[];
}) {
  const { db, userId } = await requireBrandCustomer();
  const { data, error } = await db.rpc("save_brand_knowledge", {
    p_user: userId,
    p_brand: input.brandId ?? null,
    p_revision: input.revision,
    p_facts: input.facts,
  });
  if (error || !Number.isInteger(data))
    throw new Error(
      error?.message.includes("knowledge_changed")
        ? "Brand knowledge changed. Reload before saving."
        : "Could not save knowledge.",
    );
  return { revision: Number(data) };
}

export async function getBrandKnowledgeSuggestions(brandId?: string) {
  const { db, userId } = await requireBrandCustomer();
  const profileQuery = db
    .from(brandId ? "customer_brands" : "brand_dna")
    .select("*")
    .eq("user_id", userId);
  const refQuery = db
    .from("brand_reference_profiles")
    .select("file_name,palette,brightness")
    .eq("user_id", userId)
    .eq("use_in_context", true);
  const assetQuery = db
    .from("studio_assets")
    .select("title,creative_feedback")
    .eq("user_id", userId)
    .eq("review_status", "approved")
    .eq("reuse_scope", "brand");
  const [profile, references, assets] = await Promise.all([
    (brandId ? profileQuery.eq("id", brandId) : profileQuery).single(),
    (brandId ? refQuery.eq("brand_id", brandId) : refQuery.is("brand_id", null))
      .order("created_at", { ascending: false })
      .limit(3),
    (brandId ? assetQuery.eq("brand_id", brandId) : assetQuery.is("brand_id", null))
      .order("created_at", { ascending: false })
      .limit(3),
  ]);
  if (profile.error || !profile.data || references.error || assets.error)
    throw new Error("Could not load brand evidence");
  const raw = profile.data.discovery;
  const answers =
    raw && typeof raw === "object"
      ? brandId
        ? raw
        : raw.brandName === profile.data.brand_name
          ? raw.answers
          : {}
      : {};
  const safeAnswers =
    answers && typeof answers === "object"
      ? Object.fromEntries(
          Object.entries(answers).filter((e): e is [string, string] => typeof e[1] === "string"),
        )
      : {};
  return suggestBrandKnowledge({
    profile: profile.data,
    answers: safeAnswers,
    references: (references.data ?? []).map((r) => ({
      fileName: String(r.file_name),
      palette: (Array.isArray(r.palette) ? r.palette : []).map(String),
      brightness: Number(r.brightness),
    })),
    preferences: (assets.data ?? []).map((r) => ({
      title: String(r.title),
      feedback: String(r.creative_feedback),
    })),
  });
}
