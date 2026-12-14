import {
  appendConsoleEvent,
  isMissingTableError,
  requireWorkspaceMember,
} from "@/services/supabase-console.server";
import { appendLegalFooter, sendEmailViaGhl } from "@/services/ghl.server";
import { dispatchN8nJob, markStuckJobsFailed } from "@/services/n8n.server";
import {
  moveDemo,
  moveMessage,
  moveProspect,
  parseProspectStatus,
} from "@/domain/transitions";
import { pickProspectsForDailyQuota } from "@/domain/planner";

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

  await markStuckJobsFailed(ctx.db, ctx.workspaceId);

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
    if (storagePath) {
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
  if(ctx.role!=="owner")throw new Error("Owner approval required");
  const { data: msg, error } = await ctx.db
    .from("messages")
    .select("*, contact_channels(value, kind), prospects(status)")
    .eq("id", messageId)
    .eq("workspace_id", ctx.workspaceId)
    .single();

  if (error || !msg) throw new Error("Message not found");
  if(msg.status!=="draft")throw new Error("Only a draft can be approved; check existing send status before retrying.");
  if(msg.scheduled_for&&new Date(String(msg.scheduled_for)).getTime()>Date.now())throw new Error("Follow-up is not due yet");

  const ch =
    typeof msg.contact_channels === "object" &&
    msg.contact_channels !== null &&
    !Array.isArray(msg.contact_channels)
      ? msg.contact_channels
      : null;
  const email = ch && "value" in ch ? String(ch.value) : "";

  const nowIso = new Date().toISOString();
  moveMessage(msg.status, "approved", { footerIncluded: true, approvedBy: ctx.userId });

  const { data:approved,error: approveErr } = await ctx.db
    .from("messages")
    .update({
      status: "approved",
      footer_included: true,
      approved_by: ctx.userId,
      approved_at: nowIso,
    })
    .eq("id", messageId).eq("workspace_id",ctx.workspaceId).eq("status","draft").eq("updated_at",msg.updated_at).select("id").maybeSingle();
  if (approveErr||!approved) {
    return { sent: false, reason: approveErr?.message??"Draft already changed or approved" };
  }

  const { data:claimed,error: sendingErr } = await ctx.db
    .from("messages")
    .update({ status: "sending" })
    .eq("id", messageId).eq("workspace_id",ctx.workspaceId).eq("status","approved").eq("approved_by",ctx.userId).select("id").maybeSingle();
  if (sendingErr||!claimed) {
    return { sent: false, reason: sendingErr?.message??"Send already claimed or cancelled" };
  }

  let providerConfirmed=false;
  try {
    const ghl = await sendEmailViaGhl({
      messageStatus: "sending",
      to: email,
      subject: String(msg.subject ?? "Spec concept for your brand"),
      bodyText: String(msg.body),
      idempotencyKey: String(msg.idempotency_key),
    });

    providerConfirmed=true;
    const {data:sent,error:sentError}=await ctx.db
      .from("messages")
      .update({
        status: "sent",
        sent_at: new Date().toISOString(),
        ghl_message_id: ghl.ghlMessageId,
      })
      .eq("id", messageId).eq("workspace_id",ctx.workspaceId).eq("status","sending").select("id").maybeSingle();
    if(sentError||!sent)throw new Error("Provider accepted message; reconcile send before retrying");

    if (msg.demo_id) {
      await ctx.db
        .from("demos")
        .update({ status: moveDemo("ready", "approved"), approved_at: nowIso })
        .eq("id", String(msg.demo_id));
    }

    const pRec = toRecord(msg.prospects);
    const prospectStatus = parseProspectStatus(pRec?.["status"], "demo_ready");

    const nextProspectStatus = moveProspect(prospectStatus, "contacted", {
      now: new Date(),
    });
    await ctx.db
      .from("prospects")
      .update({ status: nextProspectStatus })
      .eq("id", String(msg.prospect_id));

    if (Number(msg.sequence_step) === 0) {
      const day4 = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000).toISOString();
      const day10 = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString();
      await ctx.db.from("messages").upsert(
        [
          {
            workspace_id: ctx.workspaceId,
            prospect_id: msg.prospect_id,
            channel_id: msg.channel_id,
            demo_id: msg.demo_id,
            sequence_id: msg.sequence_id,
            sequence_step: 1,
            subject: `Re: ${String(msg.subject ?? "Spec concept for your brand")}`,
            body: "Quick follow-up on the spec concept I sent over earlier this week. Happy to walk through how we'd tailor this for your next campaign.",
            status: "draft",
            scheduled_for: day4,
          },
          {
            workspace_id: ctx.workspaceId,
            prospect_id: msg.prospect_id,
            channel_id: msg.channel_id,
            demo_id: msg.demo_id,
            sequence_id: msg.sequence_id,
            sequence_step: 2,
            subject: `Re: ${String(msg.subject ?? "Spec concept for your brand")}`,
            body: "Last check-in on the spec demo—if now isn't the right time, no worries at all. Let me know if you'd like us to revisit next quarter.",
            status: "draft",
            scheduled_for: day10,
          },
        ],
        { onConflict: "sequence_id,sequence_step" },
      );
    }

    await appendConsoleEvent(ctx.db, {
      workspaceId: ctx.workspaceId,
      actor: `user:${ctx.userId}`,
      entity: "message",
      entityId: messageId,
      type: "message.sent",
      payload: { ghl_message_id: ghl.ghlMessageId },
    });

    return { sent: true };
  } catch (sendErr) {
    const errText = sendErr instanceof Error ? sendErr.message : "send_failed";
    // Transport errors may mean the provider received the message. Never automatically retry.
    await ctx.db.from("messages").update({error:errText}).eq("id",messageId).eq("workspace_id",ctx.workspaceId).eq("status","sending");
    return {sent:providerConfirmed,reason:"Send outcome requires reconciliation. Do not resend automatically."};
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
  await ctx.db
    .from("prospects")
    .update({ status: nextStatus })
    .eq("id", String(msg.prospect_id));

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
  const ctx = await requireWorkspaceMember();
  const { data: ws } = await ctx.db
    .from("workspaces")
    .select("daily_demo_quota")
    .eq("id", ctx.workspaceId)
    .single();

  const dailyQuota = typeof ws?.daily_demo_quota === "number" ? ws.daily_demo_quota : 5;
  const todayIso = new Date().toISOString().slice(0, 10);

  const [{ count: plannedToday }, { data: candidates }] = await Promise.all([
    ctx.db
      .from("demos")
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", ctx.workspaceId)
      .gte("created_at", `${todayIso}T00:00:00Z`),
    ctx.db
      .from("prospects")
      .select("id, status, created_at, website, visible_opportunity, qualification_scores(total)")
      .eq("workspace_id", ctx.workspaceId)
      .eq("status", "qualified"),
  ]);

  const detailsMap = new Map<string, { website: string; notes: string }>();
  const mapped = (candidates ?? []).map((c) => {
    const qs =
      typeof c.qualification_scores === "object" &&
      c.qualification_scores !== null &&
      "total" in c.qualification_scores
        ? Number(c.qualification_scores.total)
        : 0;
    const id = String(c.id);
    detailsMap.set(id, {
      website: typeof c.website === "string" ? c.website : "",
      notes: typeof c.visible_opportunity === "string" ? c.visible_opportunity : "",
    });
    return {
      id,
      status: String(c.status),
      createdAt: String(c.created_at),
      totalScore: qs,
    };
  });

  const chosen = pickProspectsForDailyQuota({
    candidates: mapped,
    dailyQuota,
    demosAlreadyPlannedToday: plannedToday ?? 0,
    unmetFromYesterday: 0,
  });

  for (const prospect of chosen) {
    const info = detailsMap.get(prospect.id);
    await ctx.db.from("prospects").update({ status: "demo_queued" }).eq("id", prospect.id);
    await dispatchN8nJob({
      db: ctx.db,
      workspaceId: ctx.workspaceId,
      kind: "demo.generate",
      idempotencyKey: `daily:${todayIso}:${prospect.id}`,
      input: {
        prospect_id: prospect.id,
        kind: "spec_ad",
        inputs: {
          website: info?.website ?? "",
          image_urls: [],
          notes: info?.notes ?? "",
        },
      },
    });
  }

  return { queuedCount: chosen.length };
}

export async function retryFailedJob(jobId: string): Promise<{ newJobId: string }> {
  const ctx = await requireWorkspaceMember();
  const { data: job, error } = await ctx.db
    .from("jobs")
    .select("*")
    .eq("id", jobId)
    .eq("workspace_id", ctx.workspaceId)
    .single();
  if (error || !job) throw new Error("Job not found");

  const kindVal = String(job.kind);
  const allowedKind =
    kindVal === "research.run" ||
    kindVal === "prospect.score" ||
    kindVal === "demo.generate" ||
    kindVal === "message.draft" ||
    kindVal === "onboarding.start" ||
    kindVal === "engine.monthly" ||
    kindVal === "payments.reconcile"
      ? kindVal
      : "demo.generate";

  const res = await dispatchN8nJob({
    db: ctx.db,
    workspaceId: ctx.workspaceId,
    kind: allowedKind,
    idempotencyKey: `${String(job.idempotency_key)}:manual:${Date.now()}`,
    input: toRecord(job.input) ?? {},
    attempts: Number(job.attempts ?? 0),
  });
  return { newJobId: res.jobId };
}
