import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { trackFunnelEventFn } from "./customer-projects.functions";

export function formatPrice(cents: number | null): string {
  if (cents === null) return "Custom";
  return `$${(cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)}`;
}

export const plansQuery = queryOptions({
  queryKey: ["plans"],
  queryFn: async () => {
    const { data, error } = await supabase
      .from("plans")
      .select("slug,name,monthly_price_cents,tagline,features,featured")
      .order("sort_order");
    if (error) throw new Error("Could not load plans");
    return data;
  },
});

export const mySelectionQuery = queryOptions({
  queryKey: ["plan-selection"],
  queryFn: async () => {
    const { data: u } = await supabase.auth.getUser();
    if (!u.user) return null;
    const { data, error } = await supabase
      .from("plan_selections")
      .select("plan_slug,updated_at")
      .eq("user_id", u.user.id)
      .maybeSingle();
    if (error) throw new Error("Could not load your plan");
    return data;
  },
});

export async function savePlanSelection(planSlug: string): Promise<void> {
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) throw new Error("Please sign in first");
  const { error } = await supabase
    .from("plan_selections")
    .upsert({ user_id: u.user.id, plan_slug: planSlug, updated_at: new Date().toISOString() });
  if (error) throw new Error("Could not save your plan");
  void trackFunnelEventFn({ data: { eventType: "plan_switch", userId: u.user.id, planSlug } });
}
