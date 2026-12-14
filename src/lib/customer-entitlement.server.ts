import type { SupabaseClient } from "@supabase/supabase-js";
import type { CustomerEntitlement } from "@/domain/entitlements";
import { z } from "zod";
export const studioNames = [
  "Cinema Studio",
  "Image Studio",
  "Website Studio",
  "Campaign Studio",
  "Social Studio",
  "Sound Lab",
  "3D Studio",
  "AI Creative Director",
  "Creative Director",
] as const;
const policy = z.object({
  slug: z.string(),
  delivery_model: z.enum(["self_service", "managed", "hybrid"]),
  allowed_studios: z.array(z.enum(studioNames)),
  allow_manual_quality_selection: z.boolean(),
});
export async function readCustomerEntitlement(
  db: SupabaseClient,
  planSlug: string,
): Promise<CustomerEntitlement> {
  const { data, error } = await db
    .from("plans")
    .select("slug,delivery_model,allowed_studios,allow_manual_quality_selection")
    .eq("slug", planSlug)
    .single();
  if (error || !data) throw new Error("Plan access policy unavailable. Check migration 0034.");
  const p = policy.parse(data);
  return {
    planSlug: p.slug,
    deliveryModel: p.delivery_model,
    allowedStudios: p.allowed_studios,
    allowManualQualitySelection: p.allow_manual_quality_selection,
  };
}
