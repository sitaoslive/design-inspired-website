import type { SupabaseClient } from "@supabase/supabase-js";
export async function getStudioPrices(db: SupabaseClient) {
  const { data, error } = await db
    .from("studio_credit_prices")
    .select("operation,credits,revision")
    .order("operation");
  if (error || !data?.length) throw new Error("Studio pricing unavailable. Check migration 0031.");
  return data.map((p) => ({
    operation: String(p.operation),
    credits: Number(p.credits),
    revision: Number(p.revision),
  }));
}
export async function getStudioPrice(db: SupabaseClient, operation: string) {
  const { data, error } = await db
    .from("studio_credit_prices")
    .select("credits")
    .eq("operation", operation)
    .single();
  if (error || !data || !Number.isInteger(data.credits) || data.credits < 1)
    throw new Error("Studio pricing unavailable");
  return Number(data.credits);
}
