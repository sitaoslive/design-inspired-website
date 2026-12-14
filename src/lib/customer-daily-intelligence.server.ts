import { z } from "zod";
import { getConsoleAdminClient } from "@/services/supabase-console.server";
import { requireCustomerUserId } from "./customer-auth.server";

const evidenceSchema = z.object({
  goals: z.number().int().nonnegative(),
  overdueGoals: z.number().int().nonnegative(),
  openTasks: z.number().int().nonnegative(),
  overdueTasks: z.number().int().nonnegative(),
  pendingApprovals: z.number().int().nonnegative(),
  blockedApprovals: z.number().int().nonnegative(),
  connectedApps: z.number().int().nonnegative(),
  unhealthyApps: z.number().int().nonnegative(),
  completedToday: z.number().int().nonnegative(),
  nextTasks: z
    .array(
      z.object({
        id: z.string().uuid(),
        title: z.string(),
        department: z.string(),
        status: z.string(),
      }),
    )
    .max(5),
});

export async function readCustomerDailyIntelligence() {
  const userId = await requireCustomerUserId();
  const db = getConsoleAdminClient();
  const [settings, briefing] = await Promise.all([
    db
      .from("customer_business_review_settings")
      .select("enabled,local_hour")
      .eq("user_id", userId)
      .maybeSingle(),
    db
      .from("customer_business_briefings")
      .select("local_day,observed_at,evidence")
      .eq("user_id", userId)
      .order("local_day", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  if (settings.error || briefing.error) throw new Error("Daily intelligence is unavailable.");
  return {
    enabled: settings.data?.enabled === true,
    hour: Number(settings.data?.local_hour ?? 8),
    briefing: briefing.data
      ? {
          localDay: String(briefing.data.local_day),
          observedAt: String(briefing.data.observed_at),
          evidence: evidenceSchema.parse(briefing.data.evidence),
        }
      : null,
  };
}

export async function refreshCustomerDailyIntelligence() {
  const userId = await requireCustomerUserId();
  const db = getConsoleAdminClient();
  const { error } = await db.rpc("refresh_customer_business_briefing", { p_user: userId });
  if (error) throw new Error("MUSE could not refresh your recorded business signals.");
  return { ok: true };
}

export async function saveCustomerDailyIntelligence(input: { enabled: boolean; hour: number }) {
  const userId = await requireCustomerUserId();
  const db = getConsoleAdminClient();
  const { error, data } = await db.rpc("save_customer_review_settings", {
    p_user: userId,
    p_enabled: input.enabled,
    p_hour: input.hour,
  });
  if (error || data !== true) throw new Error("Your briefing preference could not be saved.");
  return { ok: true };
}
