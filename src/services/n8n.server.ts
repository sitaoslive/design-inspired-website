import type { SupabaseClient } from "@supabase/supabase-js";
import { signHmac } from "@/lib/hmac";
import { logEvent } from "@/lib/logger";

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
  const baseUrl = process.env["N8N_BASE_URL"]?.replace(/\/+$/, "");
  const secret = process.env["N8N_HMAC_SECRET"];

  if (!baseUrl || !secret) {
    return { jobId, dispatched: false, reason: "n8n_not_configured" };
  }

  const payload = JSON.stringify({
    job_id: jobId,
    workspace_id: params.workspaceId,
    kind: params.kind,
    idempotency_key: params.idempotencyKey,
    input: params.input,
  });

  const signature = await signHmac(payload, secret);

  try {
    const res = await fetch(`${baseUrl}/webhook/v1/${params.kind}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-trinity-signature": signature,
      },
      body: payload,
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
