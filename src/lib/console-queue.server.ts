import { queueAcquisition } from "./acquisition.server";
import { isMissingTableError, requireWorkspaceMember } from "@/services/supabase-console.server";
import { appendLegalFooter, sendEmailViaGhl, prepareOutreachBody } from "@/services/ghl.server";
import { dispatchN8nJob } from "@/services/n8n.server";
import { moveProspect, parseProspectStatus } from "@/domain/transitions";

function toRecord(val: unknown): Record<string, unknown> | null {
  if (typeof val === "object" && val !== null && !Array.isArray(val)) {
    return Object.fromEntries(Object.entries(val));
  }
  return null;
}

export interface QueueItemView {
  messageId: string;
  prospectId: string;
  companyName: string;
  domain: string;
  segment: string;
  sourceUrl: string;
  prospectStatus: string;
  subject: string;
  body: string;
  footerPreview: string;
  channelEmail: string;
  demoId: string | null;
  demoKind: string | null;
  demoSignedUrl: string | null;
  rationale: string | null;
  totalScore: number | null;
  createdAt: string;
}

export async function listQueueItems(): Promise<{
  items: QueueItemView[];
  failedJobs: Array<{ id: string; kind: string; last_error: string | null; attempts: number }>;
}> {
  const ctx = await requireWorkspaceMember();

  // Do not mutate or automatically retry uncertain external jobs on a read.

  const { data: messages, error } = await ctx.db
    .from("messages")
    .select(
      "id, prospect_id, channel_id, demo_id, subject, body, status, created_at, prospects(company_name, domain, segment, source_url, status), contact_channels(value, kind), demos(id, kind, storage_path)",
    )
    .eq("workspace_id", ctx.workspaceId)
    .eq("status", "draft")
    .order("created_at", { ascending: true })
    .limit(50);

  if (error) {
    if (isMissingTableError(error)) return { items: [], failedJobs: [] };
    throw new Error(error.message);
  }

  const prospectIds = (messages ?? [])
    .map((m) => (typeof m.prospect_id === "string" ? m.prospect_id : ""))
    .filter(Boolean);

  const { data: scores } = prospectIds.length
    ? await ctx.db
        .from("qualification_scores")
        .select("prospect_id, total, rationale")
        .in("prospect_id", prospectIds)
        .eq("workspace_id", ctx.workspaceId)
    : { data: [] };

  const scoreMap = new Map<string, { total: number; rationale: string }>();
  for (const s of scores ?? []) {
    if (typeof s.prospect_id === "string" && typeof s.total === "number") {
      scoreMap.set(s.prospect_id, {
        total: s.total,
        rationale: typeof s.rationale === "string" ? s.rationale : "",
      });
    }
  }

  const items: QueueItemView[] = [];
  for (const row of messages ?? []) {
    const p = toRecord(row.prospects);
    const ch = toRecord(row.contact_channels);
    const d = toRecord(row.demos);

    let signedUrl: string | null = null;
    const storagePath = d && typeof d["storage_path"] === "string" ? d["storage_path"] : null;
    if (storagePath && storagePath.startsWith(ctx.workspaceId + "/")) {
      const { data: signed } = await ctx.db.storage
        .from("demos")
        .createSignedUrl(storagePath, 3600);
      signedUrl = signed?.signedUrl ?? null;
    }

    const prospectId = String(row.prospect_id);
    const sc = scoreMap.get(prospectId);
    const bodyText = typeof row.body === "string" ? row.body : "";

    items.push({
      messageId: String(row.id),
      prospectId,
      companyName: p && typeof p["company_name"] === "string" ? p["company_name"] : "Unknown",
      domain: p && typeof p["domain"] === "string" ? p["domain"] : "",
      segment: p && typeof p["segment"] === "string" ? p["segment"] : "",
      sourceUrl: p && typeof p["source_url"] === "string" ? p["source_url"] : "",
      prospectStatus: p && typeof p["status"] === "string" ? p["status"] : "",
      subject: typeof row.subject === "string" ? row.subject : "",
      body: bodyText,
      footerPreview: appendLegalFooter("").trim(),
      channelEmail: ch && typeof ch["value"] === "string" ? ch["value"] : "",
      demoId: row.demo_id ? String(row.demo_id) : null,
      demoKind: d && typeof d["kind"] === "string" ? d["kind"] : null,
      demoSignedUrl: signedUrl,
      rationale: sc?.rationale ?? null,
      totalScore: sc?.total ?? null,
      createdAt: String(row.created_at),
    });
  }

  const { data: failedJobs } = await ctx.db
    .from("jobs")
    .select("id, kind, last_error, attempts")
    .eq("workspace_id", ctx.workspaceId)
    .eq("status", "failed")
    .order("created_at", { ascending: false })
    .limit(10);

  return {
    items,
    failedJobs: (failedJobs ?? []).map((j) => ({
      id: String(j.id),
      kind: String(j.kind),
      last_error: typeof j.last_error === "string" ? j.last_error : null,
      attempts: typeof j.attempts === "number" ? j.attempts : 0,
    })),
  };
}

export async function editDraftMessage(input: {
  messageId: string;
  subject: string;
  body: string;
}): Promise<{ ok: boolean }> {
  const ctx = await requireWorkspaceMember();
  const { error } = await ctx.db
    .from("messages")
    .update({ subject: input.subject, body: input.body })
    .eq("id", input.messageId)
    .eq("workspace_id", ctx.workspaceId)
    .eq("status", "draft");
  if (error) throw new Error(error.message);
  return { ok: true };
}

export async function approveAndSendQueueMessage(messageId: string): Promise<{
  sent: boolean;
  reason?: string;
}> {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner approval required");
  const { data: msg, error } = await ctx.db
    .from("messages")
    .select("*, contact_channels(value, kind), prospects(status)")
    .eq("id", messageId)
    .eq("workspace_id", ctx.workspaceId)
    .single();

  if (error || !msg) throw new Error("Message not found");
  if (msg.status !== "draft")
    throw new Error("Only a draft can be approved; check existing send status before retrying.");
  if (msg.scheduled_for && new Date(String(msg.scheduled_for)).getTime() > Date.now())
    throw new Error("Follow-up is not due yet");

  const approvedBody = prepareOutreachBody(String(msg.body), ctx.workspaceId);
  const { data: claim, error: claimError } = await ctx.db.rpc("claim_approved_message", {
    p_workspace: ctx.workspaceId,
    p_actor: ctx.userId,
    p_message: messageId,
    p_expected: msg.updated_at,
    p_body: approvedBody,
  });
  if (claimError || !claim)
    return {
      sent: false,
      reason: "Draft not eligible, changed, suppressed or daily cap reached. Refresh the queue.",
    };
  try {
    const result = await sendEmailViaGhl({
      messageStatus: "sending",
      to: String(claim.email),
      subject: String(claim.subject),
      bodyText: String(claim.body),
      idempotencyKey: String(claim.idempotencyKey),
    });
    const { data: confirmed, error: confirmError } = await ctx.db.rpc("confirm_approved_message", {
      p_workspace: ctx.workspaceId,
      p_message: messageId,
      p_provider_id: result.ghlMessageId,
    });
    if (confirmError || confirmed !== true)
      throw new Error("provider_accepted_database_unconfirmed");
    return { sent: true };
  } catch {
    await ctx.db
      .from("messages")
      .update({ error: "Provider outcome requires reconciliation. Do not resend." })
      .eq("id", messageId)
      .eq("workspace_id", ctx.workspaceId)
      .eq("status", "sending");
    return {
      sent: false,
      reason: "Send outcome uncertain. Reconcile the provider record before any repeat.",
    };
  }
}

export async function skipQueueMessage(messageId: string): Promise<{ ok: boolean }> {
  const ctx = await requireWorkspaceMember();
  const { data: msg } = await ctx.db
    .from("messages")
    .select("id, prospect_id, demo_id, prospects(status)")
    .eq("id", messageId)
    .eq("workspace_id", ctx.workspaceId)
    .single();
  if (!msg) throw new Error("Message not found");

  await ctx.db.from("messages").update({ status: "cancelled" }).eq("id", messageId);
  if (msg.demo_id) {
    await ctx.db.from("demos").update({ status: "rejected" }).eq("id", String(msg.demo_id));
  }

  const pRec = toRecord(msg.prospects);
  const currentStatus = parseProspectStatus(pRec?.["status"], "demo_ready");

  const nextStatus = moveProspect(currentStatus, "qualified", { now: new Date() });
  await ctx.db.from("prospects").update({ status: nextStatus }).eq("id", String(msg.prospect_id));

  return { ok: true };
}

export async function regenerateQueueDemo(messageId: string): Promise<{ jobId: string }> {
  const ctx = await requireWorkspaceMember();
  const { data: msg } = await ctx.db
    .from("messages")
    .select("id, prospect_id, demo_id, prospects(website, visible_opportunity)")
    .eq("id", messageId)
    .eq("workspace_id", ctx.workspaceId)
    .single();
  if (!msg) throw new Error("Message not found");

  await ctx.db.from("messages").update({ status: "cancelled" }).eq("id", messageId);
  if (msg.demo_id) {
    await ctx.db.from("demos").update({ status: "rejected" }).eq("id", String(msg.demo_id));
  }

  const p = toRecord(msg.prospects);

  const res = await dispatchN8nJob({
    db: ctx.db,
    workspaceId: ctx.workspaceId,
    kind: "demo.generate",
    idempotencyKey: `demo.regen:${msg.prospect_id}:${Date.now()}`,
    input: {
      prospect_id: msg.prospect_id,
      kind: "spec_ad",
      inputs: {
        website: p && typeof p["website"] === "string" ? p["website"] : "",
        image_urls: [],
        notes: p && typeof p["visible_opportunity"] === "string" ? p["visible_opportunity"] : "",
      },
    },
  });

  return { jobId: res.jobId };
}

export async function triggerDailyQuotaPlanner(): Promise<{ queuedCount: number }> {
  const result = await queueAcquisition();
  return { queuedCount: result.queuedCount };
}

export async function retryFailedJob(jobId: string): Promise<{ newJobId: string }> {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner access required");
  const { data: job, error } = await ctx.db
    .from("jobs")
    .select("*")
    .eq("id", jobId)
    .eq("workspace_id", ctx.workspaceId)
    .single();
  if (error || !job) throw new Error("Job not found");

  if (job.status !== "failed") throw new Error("Only failed jobs may be reviewed for recovery");
  if (job.kind === "onboarding.start" || job.kind === "engine.monthly")
    throw new Error("Use Paid client fulfilment to recover internal preparation jobs.");
  throw new Error(
    "External job may have executed. Reconcile provider evidence before submitting a new request.",
  );
}
