import type { SupabaseClient } from "@supabase/supabase-js";
import { signHmac } from "@/lib/hmac";
import { logEvent } from "@/lib/logger";
import { legacyN8nScope } from "./legacy-n8n-scope.server";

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
  // Keep legacy provider dispatch disabled until a universal paid-action reservation exists.
  // Explicit opt-in authorizes this legacy integration, not a budget or an external retry.

  const payload = JSON.stringify({
    job_id: jobId,
    workspace_id: params.workspaceId,
    kind: params.kind,
    idempotency_key: params.idempotencyKey,
    input: params.input,
  });

  const signature = await signHmac(payload, scope.secret);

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
      return { jobId, dispatched: false, reason: `http_${res.status}` };
    }

    await params.db
      .from("jobs")
      .update({ status: "running", started_at: new Date().toISOString() })
      .eq("id", jobId);

    return { jobId, dispatched: true };
  } catch (err) {
    logEvent("error", "n8n_dispatch_error", {
      job_id: jobId,
      workspace_id: params.workspaceId,
      error: err instanceof Error ? err.message : "network_error",
    });
    return { jobId, dispatched: false, reason: "network_error" };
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
      last_error: "job_timeout_15m",
      finished_at: new Date().toISOString(),
    })
    .eq("workspace_id", workspaceId)
    .eq("status", "running")
    .lt("started_at", fifteenMinsAgo)
    .select("id");

  if (error || !data) return 0;
  return data.length;
}
