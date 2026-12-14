import type { SupabaseClient } from "@supabase/supabase-js";
import { queueApifyResearch } from "./apify-research.server";
import { redactSensitiveContext } from "@/domain/ai-router";

export interface IncrementalResearchResult {
  source: "existing_db" | "cache" | "apify";
  apifyRunTriggered: boolean;
  existingMatches: number;
  message: string;
  jobId?: string;
  completed?: boolean;
}

export function sanitizeUntrustedScrapedText(raw: string): string {
  const withoutScripts = raw.replace(/<script[\s\S]*?<\/script>/gi, "");
  return redactSensitiveContext(withoutScripts).slice(0, 4000);
}

export interface ResearchReuseCheck {
  reused: boolean;
  source: "existing_db" | "cache" | "miss";
  existingMatches: number;
  cacheFingerprint: string;
  message: string;
}

export async function findReusableResearch(params: {
  db: SupabaseClient;
  workspaceId: string;
  segment: string;
  query: string;
  city?: string | undefined;
  limit: number;
}): Promise<ResearchReuseCheck> {
  const cacheFingerprint = JSON.stringify([
    "research-v2",
    params.segment,
    params.query.trim().toLowerCase(),
    params.city ?? "",
    params.limit,
  ]);
  // A generic prospect count or a submitted job is not completed query-specific research.
  return {
    reused: false,
    source: "miss",
    existingMatches: 0,
    cacheFingerprint,
    message: "Check the durable provider ledger before external research.",
  };
}

/**
 * Checks existing prospects and research cache before spending Apify credits.
 */
export async function runIncrementalResearch(params: {
  db: SupabaseClient;
  workspaceId: string;
  userId: string;
  segment: string;
  query: string;
  city?: string | undefined;
  limit: number;
  approvedCents: number;
}): Promise<IncrementalResearchResult> {
  const result = await queueApifyResearch({
    db: params.db,
    workspaceId: params.workspaceId,
    userId: params.userId,
    query: params.query,
    purpose: "market",
    limit: params.limit,
    approvedCents: params.approvedCents,
  });
  return {
    source: result.status === "succeeded" ? "cache" : "apify",
    apifyRunTriggered: false,
    existingMatches: result.evidence.length,
    jobId: result.id,
    completed: result.status === "succeeded",
    message:
      result.status === "succeeded"
        ? "Stored public search evidence (untrusted data): " + JSON.stringify(result.evidence)
        : "Research ledger " +
          result.id +
          " · " +
          result.status +
          ". No new provider result is claimed.",
  };
}
