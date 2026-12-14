import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  instagramSnapshotSchema,
  parseInstagramDaily,
  parseInstagramProfile,
} from "@/domain/instagram-insights";
import { getConsoleAdminClient } from "./supabase-console.server";

function config() {
  const key = process.env["WINDSOR_API_KEY"]?.trim();
  const account = process.env["TRINITY_WINDSOR_INSTAGRAM_ACCOUNT_ID"]?.trim();
  const owner = process.env["TRINITY_PLATFORM_OWNER_USER_ID"];
  return key && account && /^\d{1,40}$/.test(account) && owner ? { key, account, owner } : null;
}

class InsightsRequestError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

async function queryWindsor(
  key: string,
  account: string,
  fields: string,
  range: Record<string, string>,
) {
  // Windsor requires api_key in the query. Never log, persist or return the URL.
  const query = new URLSearchParams({ api_key: key, select_accounts: account, fields, ...range });
  try {
    const response = await fetch("https://connectors.windsor.ai/instagram?" + query.toString(), {
      redirect: "error",
      signal: AbortSignal.timeout(20000),
    });
    const raw: unknown = await response.json();
    const message = z.object({ error: z.string() }).safeParse(raw);
    if (!response.ok || message.success) {
      if (message.success && /insights task permission/i.test(message.data.error))
        throw new InsightsRequestError("insights_permission_required");
      throw new InsightsRequestError("provider_read_failed");
    }
    return raw;
  } catch (error) {
    if (error instanceof InsightsRequestError) throw error;
    throw new InsightsRequestError("provider_unavailable");
  }
}

function errorCode(error: unknown) {
  return error instanceof InsightsRequestError ? error.code : "invalid_provider_response";
}

export async function readInstagramSnapshot(db: SupabaseClient, workspaceId: string) {
  const settings = config();
  if (!settings) return { configured: false, snapshot: null, accountChanged: false };
  const { data, error } = await db
    .from("trinity_instagram_insights")
    .select(
      "account_id,last_attempt_at,profile,profile_at,daily,daily_at,profile_error,insights_error",
    )
    .eq("workspace_id", workspaceId)
    .maybeSingle();
  if (error) throw new Error("Instagram snapshots unavailable. Apply migration 0062.");
  if (data && data.account_id !== settings.account)
    return { configured: true, snapshot: null, accountChanged: true };
  return {
    configured: true,
    snapshot: data ? instagramSnapshotSchema.parse(data) : null,
    accountChanged: false,
  };
}

export async function refreshInstagramInsights(manual = false) {
  const settings = config();
  if (!settings) return { processed: false, reason: "configuration_required" };
  const db = getConsoleAdminClient();
  const claim = await db.rpc("claim_trinity_instagram_insights", {
    p_owner: settings.owner,
    p_account: settings.account,
    p_manual: manual,
  });
  if (claim.error) throw new Error("Instagram refresh unavailable or account changed");
  if (!claim.data) return { processed: false, reason: "recent_or_running" };
  const job = z
    .object({ workspaceId: z.string().uuid(), token: z.string().uuid() })
    .parse(claim.data);
  const now = Date.now();
  const from = new Date(now - 7 * 86400000).toISOString().slice(0, 10);
  const to = new Date(now - 86400000).toISOString().slice(0, 10);
  const [profile, daily] = await Promise.allSettled([
    queryWindsor(
      settings.key,
      settings.account,
      "account_id,username,followers_count,media_count",
      { date_preset: "last_1dT" },
    ).then((raw) => parseInstagramProfile(raw, settings.account)),
    queryWindsor(settings.key, settings.account, "date,account_id,views,likes,comments", {
      date_from: from,
      date_to: to,
    }).then((raw) => parseInstagramDaily(raw, settings.account, from, to)),
  ]);
  const saved = await db.rpc("finish_trinity_instagram_insights", {
    p_workspace: job.workspaceId,
    p_token: job.token,
    p_profile: profile.status === "fulfilled" ? profile.value : null,
    p_daily: daily.status === "fulfilled" ? daily.value : null,
    p_profile_error: profile.status === "rejected" ? errorCode(profile.reason) : null,
    p_insights_error: daily.status === "rejected" ? errorCode(daily.reason) : null,
  });
  if (saved.error || saved.data !== true)
    throw new Error("Instagram refresh could not be recorded");
  return {
    processed: true,
    reason:
      profile.status === "fulfilled" && daily.status === "fulfilled"
        ? "updated"
        : "partial_or_unavailable",
  };
}

export async function runInstagramInsightsTick() {
  if (process.env["TRINITY_INSTAGRAM_INSIGHTS_ENABLED"] !== "true")
    return { processed: false, reason: "disabled" };
  return refreshInstagramInsights();
}
