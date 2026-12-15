import type { SupabaseClient } from "@supabase/supabase-js";
import { signHmac } from "@/lib/hmac";
import { logEvent } from "@/lib/logger";
import { legacyN8nScope, verifiedHqWorkspace } from "./legacy-n8n-scope.server";

export type N8nJobKind =
  | "research.run"
  | "prospect.score"
  | "demo.generate"
  | "message.draft"
  | "onboarding.start"
  | "engine.monthly"
  | "payments.reconcile";

export interface DispatchJobInput {
  db: SupabaseClient;
  workspaceId: string;
  kind: N8nJobKind;
  idempotencyKey: string;
  input: Record<string, unknown>;
  attempts?: number;
}

export async function dispatchN8nJob(params: DispatchJobInput): Promise<{
  jobId: string;
  dispatched: boolean;
  reason?: string;
}> {
  if ((await verifiedHqWorkspace(params.db)) !== params.workspaceId)
    throw new Error("Private HQ workspace not verified");
  const attempt = (params.attempts ?? 0) + 1;
  if (!Number.isSafeInteger(attempt) || attempt < 1 || attempt > 5)
    throw new Error("Invalid n8n attempt");
  const { data: job, error: insertErr } = await params.db
    .from("jobs")
    .insert({
      workspace_id: params.workspaceId,
      kind: params.kind,
      status: "queued",
      idempotency_key: params.idempotencyKey,
      input: params.input,
      attempts: params.attempts ?? 0,
    })
    .select("id")
    .single();

  if (insertErr || !job) {
    throw new Error(`job_insert_failed: ${insertErr?.message ?? "unknown"}`);
  }

  const jobId = String(job.id);
  const scope = await legacyN8nScope(params.db);
  if (!scope || scope.workspaceId !== params.workspaceId) {
    return { jobId, dispatched: false, reason: "n8n_not_authorized_for_hq" };
  }
  // The opt-in must remain disabled until the legacy workflow cost and permission review passes.

  const payload = JSON.stringify({
    job_id: jobId,
    workspace_id: params.workspaceId,
    kind: params.kind,
    idempotency_key: params.idempotencyKey,
    attempt,
    input: params.input,
  });

  const signature = await signHmac(payload, scope.secret);

  // Persist the attempt before the provider can send its callback.
  const claimed = await params.db
    .from("jobs")
    .update({
      status: "running",
      attempts: attempt,
      started_at: new Date().toISOString(),
      output: { n8nDispatchAttempt: attempt },
    })
    .eq("id", jobId)
    .eq("workspace_id", params.workspaceId)
    .eq("status", "queued")
    .select("id")
    .maybeSingle();
  if (claimed.error || !claimed.data) throw new Error("Could not claim n8n dispatch");

  try {
    const res = await fetch(`${scope.origin}/webhook/v1/${params.kind}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-trinity-signature": signature,
      },
      body: payload,
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });

    if (!res.ok) {
      logEvent("warn", "n8n_dispatch_failed", {
        job_id: jobId,
        workspace_id: params.workspaceId,
        status: res.status,
      });
      return { jobId, dispatched: false, reason: `outcome_uncertain_http_${res.status}` };
    }

    return { jobId, dispatched: true };
  } catch (err) {
    logEvent("error", "n8n_dispatch_error", {
      job_id: jobId,
      workspace_id: params.workspaceId,
      error: err instanceof Error ? err.message : "network_error",
    });
    return { jobId, dispatched: false, reason: "outcome_uncertain_network_error" };
  }
}

export async function markStuckJobsFailed(
  db: SupabaseClient,
  workspaceId: string,
): Promise<number> {
  const fifteenMinsAgo = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  const { data, error } = await db
    .from("jobs")
    .update({
      status: "failed",
      last_error: "provider_outcome_uncertain_timeout_15m_reconcile_before_retry",
      finished_at: new Date().toISOString(),
    })
    .eq("workspace_id", workspaceId)
    .eq("status", "running")
    .lt("started_at", fifteenMinsAgo)
    .select("id");

  if (error || !data) return 0;
  return data.length;
}
