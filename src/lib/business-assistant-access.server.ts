import { z } from "zod";
import { getConsoleAdminClient } from "@/services/supabase-console.server";
import { requireCustomerUserId } from "./customer-auth.server";
import { requirePlatformOwner } from "./admin-settings.server";

const accessSchema = z.object({
  status: z.enum(["not_granted", "active", "expired", "revoked", "exhausted"]),
  monthlyLimit: z.number().int().nonnegative(),
  used: z.number().int().nonnegative(),
  remaining: z.number().int().nonnegative(),
  expiresAt: z.string().nullable(),
  resetsAt: z.string(),
});

type Db = ReturnType<typeof getConsoleAdminClient>;
function enabled() {
  return process.env["TRINITY_ENABLE_BUSINESS_ASSISTANT"] === "true";
}

async function readAccess(db: Db, userId: string) {
  const { data, error } = await db.rpc("read_business_assistant_access", { p_user: userId });
  if (error) throw new Error("MUSE access is unavailable. Contact Trinity support.");
  return { ...accessSchema.parse(data), enabled: enabled() };
}

export async function getBusinessAssistantAccess() {
  const userId = await requireCustomerUserId();
  return readAccess(getConsoleAdminClient(), userId);
}

export async function getAdminBusinessAssistantAccess(userId: string) {
  const ctx = await requirePlatformOwner();
  return readAccess(ctx.db, userId);
}

export async function saveAdminBusinessAssistantAccess(input: {
  userId: string;
  monthlyRequests: number;
  days: number;
  reason: string;
  revoke: boolean;
}) {
  const ctx = await requirePlatformOwner();
  const { data, error } = await ctx.db.rpc("set_business_assistant_access", {
    p_user: input.userId,
    p_actor: ctx.userId,
    p_monthly_requests: input.monthlyRequests,
    p_days: input.days,
    p_reason: input.reason,
    p_revoke: input.revoke,
  });
  if (error || data !== true) throw new Error("Access change could not be confirmed.");
  return readAccess(ctx.db, input.userId);
}

export async function reserveBusinessAssistantRequest(db: Db, userId: string) {
  if (!enabled())
    throw new Error("MUSE is not enabled yet. Your business profile is still available.");
  const dailyLimit = Number(process.env["TRINITY_BUSINESS_DAILY_REQUEST_LIMIT"] ?? "200");
  if (!Number.isInteger(dailyLimit) || dailyLimit < 1 || dailyLimit > 100000)
    throw new Error("MUSE is paused by the platform usage configuration.");
  const { data, error } = await db.rpc("reserve_business_assistant_request", {
    p_user: userId,
    p_daily_limit: dailyLimit,
  });
  if (error) throw new Error("MUSE usage controls are unavailable. No model was called.");
  if (data === "reserved") return;
  if (data === "hourly_limit") throw new Error("Your hourly MUSE limit has been reached.");
  if (data === "platform_daily_limit")
    throw new Error("Trinity has reached its daily assistant allowance. Please try tomorrow.");
  if (data === "exhausted") throw new Error("Your monthly MUSE request allowance is exhausted.");
  throw new Error("Your MUSE access is not active. Contact Trinity to arrange access.");
}
