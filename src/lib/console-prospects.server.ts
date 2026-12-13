import {
  appendConsoleEvent,
  isMissingTableError,
  requireWorkspaceMember,
} from "@/services/supabase-console.server";
import { dispatchN8nJob } from "@/services/n8n.server";
import { runIncrementalResearch } from "@/services/research.server";
import { moveProspect, type ProspectStatus } from "@/domain/transitions";
import type { ConsoleHeaderSummary, ProspectRow } from "@/lib/console-types";
import type { manualProspectInputSchema } from "@/lib/console-schemas";
import type { z } from "zod";

export async function getConsoleHeaderSummary(): Promise<ConsoleHeaderSummary> {
  try {
    const ctx = await requireWorkspaceMember();
    const { data: ws } = await ctx.db
      .from("workspaces")
      .select("id, name, daily_demo_quota, daily_send_cap")
      .eq("id", ctx.workspaceId)
      .single();

    const todayIso = new Date().toISOString().slice(0, 10);

    const [{ count: demosApproved }, { count: sendsToday }, { count: repliesWaiting }] =
      await Promise.all([
        ctx.db
          .from("demos")
          .select("id", { count: "exact", head: true })
          .eq("workspace_id", ctx.workspaceId)
          .gte("approved_at", `${todayIso}T00:00:00Z`),
        ctx.db
          .from("messages")
          .select("id", { count: "exact", head: true })
          .eq("workspace_id", ctx.workspaceId)
          .in("status", ["sending", "sent"])
          .gte("sent_at", `${todayIso}T00:00:00Z`),
        ctx.db
          .from("prospects")
          .select("id", { count: "exact", head: true })
          .eq("workspace_id", ctx.workspaceId)
          .eq("status", "replied"),
      ]);

    return {
      workspaceId: ctx.workspaceId,
      workspaceName: typeof ws?.name === "string" ? ws.name : "Trinity AI Studio",
      demosApprovedToday: demosApproved ?? 0,
      dailyDemoQuota: typeof ws?.daily_demo_quota === "number" ? ws.daily_demo_quota : 5,
      sendsToday: sendsToday ?? 0,
      dailySendCap: typeof ws?.daily_send_cap === "number" ? ws.daily_send_cap : 20,
      repliesWaiting: repliesWaiting ?? 0,
      setupRequired: false,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg.includes("Console tables not yet applied")) {
      return {
        workspaceId: "",
        workspaceName: "Trinity AI Studio",
        demosApprovedToday: 0,
        dailyDemoQuota: 5,
        sendsToday: 0,
        dailySendCap: 20,
        repliesWaiting: 0,
        setupRequired: true,
      };
    }
    throw err;
  }
}

export async function listProspects(filters?: {
  status?: string | undefined;
  segment?: string | undefined;
  city?: string | undefined;
  minScore?: number | undefined;
}): Promise<{ prospects: ProspectRow[]; scores: Record<string, number> }> {
  const ctx = await requireWorkspaceMember();
  let query = ctx.db
    .from("prospects")
    .select("*")
    .eq("workspace_id", ctx.workspaceId)
    .order("created_at", { ascending: false })
    .limit(200);

  if (filters?.status && filters.status !== "all") {
    query = query.eq("status", filters.status);
  }
  if (filters?.segment && filters.segment !== "all") {
    query = query.eq("segment", filters.segment);
  }
  if (filters?.city) {
    query = query.ilike("city", `%${filters.city}%`);
  }

  const { data, error } = await query;
  if (error) {
    if (isMissingTableError(error)) return { prospects: [], scores: {} };
    throw new Error(error.message);
  }

  const { data: scoreRows } = await ctx.db
    .from("qualification_scores")
    .select("prospect_id, total")
    .eq("workspace_id", ctx.workspaceId);

  const scores: Record<string, number> = {};
  for (const row of scoreRows ?? []) {
    if (typeof row.prospect_id === "string" && typeof row.total === "number") {
      scores[row.prospect_id] = row.total;
    }
  }

  const prospects: ProspectRow[] = (data ?? []).filter((p): p is ProspectRow =>
    Boolean(p && typeof p.id === "string"),
  );

  const minScore = filters?.minScore ?? 0;
  const filtered =
    minScore > 0
      ? prospects.filter((p) => (scores[p.id] ?? 0) >= minScore)
      : prospects;

  return { prospects: filtered, scores };
}

export async function getProspectDetail(prospectId: string) {
  const ctx = await requireWorkspaceMember();
  const [
    { data: prospect },
    { data: channels },
    { data: score },
    { data: demos },
    { data: messages },
    { data: events },
  ] = await Promise.all([
    ctx.db
      .from("prospects")
      .select("*")
      .eq("id", prospectId)
      .eq("workspace_id", ctx.workspaceId)
      .single(),
    ctx.db.from("contact_channels").select("*").eq("prospect_id", prospectId),
    ctx.db.from("qualification_scores").select("*").eq("prospect_id", prospectId).maybeSingle(),
    ctx.db
      .from("demos")
      .select("*")
      .eq("prospect_id", prospectId)
      .order("created_at", { ascending: false }),
    ctx.db
      .from("messages")
      .select("*")
      .eq("prospect_id", prospectId)
      .order("created_at", { ascending: false }),
    ctx.db
      .from("events")
      .select("*")
      .eq("workspace_id", ctx.workspaceId)
      .eq("entity_id", prospectId)
      .order("created_at", { ascending: false })
      .limit(50),
  ]);

  return {
    prospect,
    channels: channels ?? [],
    score: score ?? null,
    demos: demos ?? [],
    messages: messages ?? [],
    events: events ?? [],
  };
}

export async function createManualProspect(
  input: z.infer<typeof manualProspectInputSchema>,
): Promise<{ id: string }> {
  const ctx = await requireWorkspaceMember();

  const { data: prospect, error } = await ctx.db
    .from("prospects")
    .insert({
      workspace_id: ctx.workspaceId,
      company_name: input.company_name,
      website: input.website || null,
      domain: input.domain,
      segment: input.segment,
      source: "manual",
      source_url: input.source_url,
      country: input.country || null,
      city: input.city || null,
      visible_opportunity: input.visible_opportunity || null,
      proposed_offer: input.proposed_offer || null,
      decision_maker_name: input.decision_maker_name || null,
      decision_maker_source_url: input.decision_maker_source_url || null,
      status: "qualified",
    })
    .select("id")
    .single();

  if (error || !prospect) {
    throw new Error(error?.message ?? "Could not create prospect");
  }

  const prospectId = String(prospect.id);
  const channelVal =
    input.channel_kind === "email"
      ? input.channel_value.toLowerCase()
      : input.channel_value;

  const { error: chErr } = await ctx.db.from("contact_channels").insert({
    workspace_id: ctx.workspaceId,
    prospect_id: prospectId,
    kind: input.channel_kind,
    value: channelVal,
    source_url: input.channel_source_url,
  });

  if (chErr) {
    throw new Error(chErr.message);
  }

  await appendConsoleEvent(ctx.db, {
    workspaceId: ctx.workspaceId,
    actor: `user:${ctx.userId}`,
    entity: "prospect",
    entityId: prospectId,
    type: "prospect.created_manual",
    payload: { domain: input.domain, segment: input.segment },
  });

  return { id: prospectId };
}

export async function queueProspectDemoNow(prospectId: string): Promise<{ jobId: string }> {
  const ctx = await requireWorkspaceMember();
  const { data: prospect, error } = await ctx.db
    .from("prospects")
    .select("id, status, website, visible_opportunity")
    .eq("id", prospectId)
    .eq("workspace_id", ctx.workspaceId)
    .single();

  if (error || !prospect) throw new Error("Prospect not found");

  const currentStatus: ProspectStatus = prospect.status;
  const nextStatus = moveProspect(currentStatus, "demo_queued", { now: new Date() });

  await ctx.db
    .from("prospects")
    .update({ status: nextStatus })
    .eq("id", prospectId);

  const jobRes = await dispatchN8nJob({
    db: ctx.db,
    workspaceId: ctx.workspaceId,
    kind: "demo.generate",
    idempotencyKey: `demo.generate:${prospectId}:${Date.now()}`,
    input: {
      prospect_id: prospectId,
      kind: "spec_ad",
      inputs: {
        website: prospect.website ?? "",
        image_urls: [],
        notes: prospect.visible_opportunity ?? "",
      },
    },
  });

  await appendConsoleEvent(ctx.db, {
    workspaceId: ctx.workspaceId,
    actor: `user:${ctx.userId}`,
    entity: "prospect",
    entityId: prospectId,
    type: "prospect.demo_queued",
    payload: { job_id: jobRes.jobId },
  });

  return { jobId: jobRes.jobId };
}

export async function suppressDomainManual(domain: string): Promise<{ ok: boolean }> {
  const ctx = await requireWorkspaceMember();
  const normalized = domain.trim().toLowerCase();
  const { error } = await ctx.db
    .from("suppression_list")
    .upsert({
      workspace_id: ctx.workspaceId,
      value: normalized,
      reason: "manual",
    });
  if (error) throw new Error(error.message);
  return { ok: true };
}

export async function disqualifyProspect(
  prospectId: string,
  reason: string,
): Promise<{ ok: boolean }> {
  const ctx = await requireWorkspaceMember();
  const { data: prospect } = await ctx.db
    .from("prospects")
    .select("status")
    .eq("id", prospectId)
    .eq("workspace_id", ctx.workspaceId)
    .single();
  if (!prospect) throw new Error("Prospect not found");

  const next = moveProspect(prospect.status, "disqualified", { now: new Date() });
  await ctx.db
    .from("prospects")
    .update({ status: next, next_action: reason.slice(0, 200) })
    .eq("id", prospectId);

  await appendConsoleEvent(ctx.db, {
    workspaceId: ctx.workspaceId,
    actor: `user:${ctx.userId}`,
    entity: "prospect",
    entityId: prospectId,
    type: "prospect.disqualified",
    payload: { reason: reason.slice(0, 200) },
  });
  return { ok: true };
}

export async function dispatchN8nResearchRun(input: {
  segment: string;
  query: string;
  city?: string | undefined;
  limit: number;
}): Promise<{ jobId: string; dispatched: boolean; reason?: string | undefined }> {
  const ctx = await requireWorkspaceMember();
  const inc = await runIncrementalResearch({
    db: ctx.db,
    workspaceId: ctx.workspaceId,
    segment: input.segment,
    query: input.query,
    city: input.city,
    limit: input.limit,
  });
  if (!inc.apifyRunTriggered && inc.source !== "apify") {
    return { jobId: "cached", dispatched: false, reason: inc.message };
  }
  const res = await dispatchN8nJob({
    db: ctx.db,
    workspaceId: ctx.workspaceId,
    kind: "research.run",
    idempotencyKey: `research:${ctx.workspaceId}:${Date.now()}`,
    input: {
      segment: input.segment,
      query: input.query,
      ...(input.city ? { city: input.city } : {}),
      limit: input.limit,
    },
  });
  return res;
}
