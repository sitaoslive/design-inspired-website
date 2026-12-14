import { queueAcquisition } from "./acquisition.server";
import { checkRateLimitEdge } from "@/lib/rate-limit.server";
import { dispatchN8nJob } from "@/services/n8n.server";
import {
  findReusableResearch,
  isPublicResearchUrl,
  runIncrementalResearch,
  syncApifyResearchRun,
} from "@/services/research.server";
import {
  appendConsoleEvent,
  isMissingTableError,
  requireWorkspaceMember,
} from "@/services/supabase-console.server";
import { moveProspect } from "@/domain/transitions";
import { scoreProspectQualification } from "@/domain/acquisition";
import type { ConsoleHeaderSummary, ProspectRow } from "@/lib/console-types";
import type { manualProspectInputSchema } from "@/lib/console-schemas";
import type { z } from "zod";

const prospectSegments = ["ecommerce", "local_premium", "launch_startup", "agency", "saas"] as const;

async function requireProspectOwner() {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner access required");
  return ctx;
}

function requirePublicHttpsUrl(value: string): URL {
  const url = isPublicResearchUrl(value);
  if (!url) throw new Error("A valid public HTTPS source URL is required");
  return url;
}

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

  const prospects: ProspectRow[] = (data ?? []).filter((p): p is ProspectRow =>
    Boolean(p && typeof p.id === "string"),
  );
  const prospectIds = prospects.map((prospect) => prospect.id);
  const { data: scoreRows, error: scoreError } =
    prospectIds.length > 0
      ? await ctx.db
          .from("qualification_scores")
          .select("prospect_id, total")
          .eq("workspace_id", ctx.workspaceId)
          .in("prospect_id", prospectIds)
      : { data: [], error: null };

  if (scoreError) throw new Error("Could not load prospect scores");

  const scores: Record<string, number> = {};
  for (const row of scoreRows ?? []) {
    if (typeof row.prospect_id === "string" && typeof row.total === "number") {
      scores[row.prospect_id] = row.total;
    }
  }

  const minScore = filters?.minScore ?? 0;
  const filtered =
    minScore > 0 ? prospects.filter((p) => (scores[p.id] ?? 0) >= minScore) : prospects;

  return { prospects: filtered, scores };
}

export async function getProspectDetail(prospectId: string) {
  const ctx = await requireWorkspaceMember();
  const { data: prospect, error: prospectError } = await ctx.db
    .from("prospects")
    .select("*")
    .eq("id", prospectId)
    .eq("workspace_id", ctx.workspaceId)
    .maybeSingle();
  if (prospectError || !prospect) throw new Error("Prospect not found");

  const [channels, score, demos, messages, events, offers] = await Promise.all([
    ctx.db.from("contact_channels").select("*")
      .eq("prospect_id", prospectId).eq("workspace_id", ctx.workspaceId),
    ctx.db.from("qualification_scores").select("*")
      .eq("prospect_id", prospectId).eq("workspace_id", ctx.workspaceId).maybeSingle(),
    ctx.db.from("demos").select("*")
      .eq("prospect_id", prospectId).eq("workspace_id", ctx.workspaceId)
      .order("created_at", { ascending: false }),
    ctx.db.from("messages").select("*")
      .eq("prospect_id", prospectId).eq("workspace_id", ctx.workspaceId)
      .order("created_at", { ascending: false }),
    ctx.db.from("events").select("*")
      .eq("workspace_id", ctx.workspaceId).eq("entity_id", prospectId)
      .order("created_at", { ascending: false }).limit(50),
    ctx.db.from("offers").select("code,name,segment,price_usd_cents,estimated_internal_cost_cents")
      .eq("active", true).in("segment", ["any", prospect.segment]),
  ]);
  if (channels.error || score.error || demos.error || messages.error || events.error || offers.error)
    throw new Error("Prospect review details could not be loaded");

  return {
    prospect,
    channels: channels.data ?? [],
    score: score.data ?? null,
    demos: demos.data ?? [],
    messages: messages.data ?? [],
    events: events.data ?? [],
    offers: (offers.data ?? []).map((offer) => ({
      code: offer.code,
      name: offer.name,
      segment: offer.segment,
      priceUsdCents: offer.price_usd_cents,
      estimatedInternalCostCents: offer.estimated_internal_cost_cents,
      profitable: offer.estimated_internal_cost_cents !== null &&
        offer.estimated_internal_cost_cents < offer.price_usd_cents,
    })),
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
      status: "new",
      next_action: "Complete human qualification before queuing a demo.",
    })
    .select("id")
    .single();

  if (error || !prospect) {
    throw new Error(error?.message ?? "Could not create prospect");
  }

  const prospectId = String(prospect.id);
  const channelVal =
    input.channel_kind === "email" ? input.channel_value.toLowerCase() : input.channel_value;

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
  const result = await queueAcquisition(prospectId);
  if (!result.jobId)
    throw new Error(
      "No eligible demo: review qualification, offer margin, suppression and daily quota.",
    );
  return { jobId: result.jobId };
}

export async function suppressDomainManual(domain: string): Promise<{ ok: boolean }> {
  const ctx = await requireWorkspaceMember();
  const normalized = domain.trim().toLowerCase();
  const { error } = await ctx.db.from("suppression_list").upsert({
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
  if (ctx.role !== "owner") throw new Error("Owner access required");
  const cleanQuery = input.query.trim();
  if (!cleanQuery) throw new Error("Research query is required");
  if (!(await checkRateLimitEdge(ctx.db, "n8n-research:" + ctx.workspaceId, 5)).allowed) {
    throw new Error("Please wait before starting another external research run");
  }
  if (process.env["TRINITY_ENABLE_PAID_RESEARCH"] !== "true") {
    return {
      jobId: "not_started",
      dispatched: false,
      reason:
        "External research is disabled (set TRINITY_ENABLE_PAID_RESEARCH=true with N8N_BASE_URL and N8N_HMAC_SECRET), or use reviewed import above.",
    };
  }
  if (!process.env["N8N_BASE_URL"] || !process.env["N8N_HMAC_SECRET"]) {
    return {
      jobId: "not_started",
      dispatched: false,
      reason: "Configure N8N_BASE_URL and N8N_HMAC_SECRET before dispatching external research.",
    };
  }

  const reusable = await findReusableResearch({
    db: ctx.db,
    workspaceId: ctx.workspaceId,
    segment: input.segment,
    query: cleanQuery,
    city: input.city,
    limit: input.limit,
  });
  if (reusable.reused) {
    return {
      jobId: "cache_hit",
      dispatched: false,
      reason: reusable.message,
    };
  }

  const result = await dispatchN8nJob({
    db: ctx.db,
    workspaceId: ctx.workspaceId,
    kind: "research.run",
    idempotencyKey: crypto.randomUUID(),
    input: {
      segment: input.segment,
      query: cleanQuery,
      city: input.city?.trim() || null,
      limit: input.limit,
    },
  });

  return result;
}

export async function startPaidResearchRun(input: {
  segment: string;
  query: string;
  city?: string | undefined;
  countryCode: string;
  limit: number;
}) {
  const ctx = await requireProspectOwner();
  if (!(prospectSegments as readonly string[]).includes(input.segment))
    throw new Error("Select a valid prospect segment");
  if (!["us", "co", "mx", "ca", "gb", "au"].includes(input.countryCode))
    throw new Error("Select a supported research country");
  const query = input.query.trim().replace(/\s+/g, " ");
  if (query.length < 3 || query.length > 300)
    throw new Error("Research query must be between 3 and 300 characters");
  if (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > 50)
    throw new Error("Research limit must be between 1 and 50");
  const city = input.city?.trim();
  if (city && city.length > 160) throw new Error("City name is too long");
  if (!(await checkRateLimitEdge(ctx.db, "apify-research-start:" + ctx.workspaceId, 5)).allowed)
    throw new Error("Research start limit reached. Wait before starting another paid run.");

  return runIncrementalResearch({
    db: ctx.db,
    workspaceId: ctx.workspaceId,
    requestedBy: ctx.userId,
    segment: input.segment,
    query,
    city,
    countryCode: input.countryCode,
    limit: input.limit,
  });
}

export async function syncPaidResearchRun(runId: string) {
  const ctx = await requireProspectOwner();
  if (!/^[A-Za-z0-9_-]{4,120}$/.test(runId) || runId.startsWith("pending_"))
    throw new Error("Research run is still starting or its ID is invalid");
  if (!(await checkRateLimitEdge(ctx.db, "apify-research-sync:" + ctx.workspaceId, 30)).allowed)
    throw new Error("Research refresh limit reached. Wait before checking again.");
  return syncApifyResearchRun({ db: ctx.db, workspaceId: ctx.workspaceId, runId });
}

export async function listPaidResearchWorkspace() {
  const ctx = await requireProspectOwner();
  const staleBefore = new Date(Date.now() - 5 * 60 * 1000).toISOString();
  const { error: staleError } = await ctx.db.from("research_runs")
    .update({
      status: "failed",
      error_code: "stale_start_placeholder",
      completed_at: new Date().toISOString(),
    })
    .eq("workspace_id", ctx.workspaceId)
    .eq("status", "queued")
    .like("provider_run_id", "pending_%")
    .lt("created_at", staleBefore);
  if (staleError) throw new Error("Stale research starts could not be reconciled");
  const [runs, records] = await Promise.all([
    ctx.db.from("research_runs")
      .select("id,provider_run_id,segment,query,city,country_code,status,records_ingested,error_code,created_at,completed_at")
      .eq("workspace_id", ctx.workspaceId).order("created_at", { ascending: false }).limit(10),
    ctx.db.from("research_records")
      .select("id,research_run_id,source_url,domain,company_name,title,snippet,status,created_at")
      .eq("workspace_id", ctx.workspaceId).eq("status", "needs_review")
      .order("created_at", { ascending: false }).limit(50),
  ]);
  if (runs.error || records.error) throw new Error("Paid research workspace could not be loaded");
  return {
    runs: (runs.data ?? []).map((run) => ({
      id: run.id, runId: run.provider_run_id, segment: run.segment, query: run.query,
      city: run.city, countryCode: run.country_code, status: run.status,
      recordsIngested: run.records_ingested, errorCode: run.error_code,
      createdAt: run.created_at, completedAt: run.completed_at,
    })),
    records: records.data ?? [],
  };
}

export async function importPaidResearchRecord(input: {
  recordId: string;
  domain: string;
  companyName: string;
}) {
  const ctx = await requireProspectOwner();
  const { data: record, error: recordError } = await ctx.db.from("research_records")
    .select("id,research_run_id,source_url,domain,company_name,snippet,status")
    .eq("id", input.recordId).eq("workspace_id", ctx.workspaceId).maybeSingle();
  if (recordError || !record || record.status !== "needs_review")
    throw new Error("Research record is unavailable or already reviewed");

  const { data: run, error: runError } = await ctx.db.from("research_runs")
    .select("segment,city,country_code,status")
    .eq("id", record.research_run_id).eq("workspace_id", ctx.workspaceId).maybeSingle();
  if (runError || !run || run.status !== "succeeded")
    throw new Error("Only completed research can be imported");
  if (!(prospectSegments as readonly string[]).includes(String(run.segment)))
    throw new Error("Research segment is no longer supported");

  const companyName = input.companyName.trim();
  if (!companyName || companyName.length > 200)
    throw new Error("Enter a valid company name");
  const domain = input.domain.trim().toLowerCase().replace(/^www\./, "");
  const domainLabels = domain.split(".");
  if (
    domainLabels.length < 2 ||
    domainLabels.some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ||
    !/^[a-z]{2,63}$/.test(domainLabels[domainLabels.length - 1] ?? "")
  ) throw new Error("Enter a valid public company domain");
  requirePublicHttpsUrl(String(record.source_url));

  const { data: suppression, error: suppressionError } = await ctx.db.from("suppression_list")
    .select("id").eq("workspace_id", ctx.workspaceId).eq("value", domain).maybeSingle();
  if (suppressionError) throw new Error("Suppression list could not be checked");
  if (suppression) throw new Error("This domain is on the suppression list and cannot be imported");

  const { data: existing, error: existingError } = await ctx.db.from("prospects")
    .select("id").eq("workspace_id", ctx.workspaceId).eq("domain", domain).maybeSingle();
  if (existingError) throw new Error("Existing prospect check failed");

  let prospectId: string;
  let created = false;
  if (existing) {
    prospectId = String(existing.id);
  } else {
    const { data: prospect, error } = await ctx.db.from("prospects").insert({
      workspace_id: ctx.workspaceId,
      company_name: companyName,
      website: "https://" + domain,
      domain,
      segment: run.segment,
      source: "apify_research",
      source_url: record.source_url,
      country: typeof run.country_code === "string" ? run.country_code.toUpperCase() : null,
      city: run.city,
      visible_opportunity: String(record.snippet ?? "").slice(0, 1000) || null,
      status: "new",
      next_action: "Verify a published business contact and complete human qualification before queuing a demo.",
    }).select("id").single();
    if (error || !prospect) throw new Error("Research prospect could not be created");
    prospectId = String(prospect.id);
    created = true;
  }

  const { data: reviewed, error: updateError } = await ctx.db.from("research_records")
    .update({ status: "imported" }).eq("id", record.id)
    .eq("workspace_id", ctx.workspaceId).eq("status", "needs_review")
    .select("id").maybeSingle();
  if (updateError || !reviewed)
    throw new Error("Prospect saved but research review status needs reconciliation");

  await appendConsoleEvent(ctx.db, {
    workspaceId: ctx.workspaceId, actor: "user:" + ctx.userId, entity: "prospect",
    entityId: prospectId,
    type: created ? "prospect.imported_from_apify_research" : "prospect.research_matched_existing",
    payload: { researchRecordId: record.id, sourceUrl: record.source_url, domain },
  });
  return { prospectId, created };
}

export async function dismissPaidResearchRecord(recordId: string) {
  const ctx = await requireProspectOwner();
  const { data, error } = await ctx.db.from("research_records")
    .update({ status: "dismissed" }).eq("id", recordId)
    .eq("workspace_id", ctx.workspaceId).eq("status", "needs_review")
    .select("id").maybeSingle();
  if (error || !data) throw new Error("Research record unavailable or already reviewed");
  return { ok: true };
}

export async function addProspectContact(input: {
  prospectId: string;
  kind: "email" | "contact_form" | "linkedin_company" | "instagram_business";
  value: string;
  sourceUrl: string;
}) {
  const ctx = await requireWorkspaceMember();
  const { data: prospect, error: prospectError } = await ctx.db.from("prospects")
    .select("id,domain,status").eq("id", input.prospectId)
    .eq("workspace_id", ctx.workspaceId).maybeSingle();
  if (prospectError || !prospect || ["do_not_contact", "disqualified"].includes(prospect.status))
    throw new Error("Prospect is unavailable for contact enrichment");

  const source = requirePublicHttpsUrl(input.sourceUrl);
  const sourceHost = source.hostname.toLowerCase().replace(/^www\./, "");
  const prospectDomain = String(prospect.domain).toLowerCase().replace(/^www\./, "");
  const companySource = sourceHost === prospectDomain || sourceHost.endsWith("." + prospectDomain);
  const socialSource =
    (input.kind === "linkedin_company" &&
      (sourceHost === "linkedin.com" || sourceHost.endsWith(".linkedin.com"))) ||
    (input.kind === "instagram_business" &&
      (sourceHost === "instagram.com" || sourceHost.endsWith(".instagram.com")));
  if (!companySource && !socialSource)
    throw new Error("Contact evidence must come from the company's own website or its official company social profile");
  const sourceUrl = source.toString();
  const value = input.kind === "email" ? input.value.trim().toLowerCase() : input.value.trim();
  if (!value || value.length > 500) throw new Error("Contact value is required");
  if (input.kind === "email" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value))
    throw new Error("Enter a valid published business email");

  const valuesToCheck = [String(prospect.domain).toLowerCase()];
  if (input.kind === "email") valuesToCheck.push(value, value.split("@")[1] ?? "");
  const { data: suppression, error: suppressionError } = await ctx.db.from("suppression_list")
    .select("id").eq("workspace_id", ctx.workspaceId).in("value", valuesToCheck)
    .limit(1).maybeSingle();
  if (suppressionError) throw new Error("Suppression list could not be checked");
  if (suppression) throw new Error("This prospect or contact is on the suppression list");

  const { data: channel, error } = await ctx.db.from("contact_channels").insert({
    workspace_id: ctx.workspaceId, prospect_id: input.prospectId,
    kind: input.kind, value, source_url: sourceUrl,
  }).select("id").single();
  if (error || !channel) throw new Error("Verified contact channel could not be saved");

  await appendConsoleEvent(ctx.db, {
    workspaceId: ctx.workspaceId, actor: "user:" + ctx.userId, entity: "prospect",
    entityId: input.prospectId, type: "prospect.contact_channel_added",
    payload: { kind: input.kind, sourceUrl },
  });
  return { id: String(channel.id) };
}

export async function qualifyProspect(input: {
  prospectId: string;
  offerCode: string;
  designScore: number;
  opportunityScore: number;
  rationale: string;
}) {
  const ctx = await requireProspectOwner();
  const { data: prospect, error: prospectError } = await ctx.db.from("prospects")
    .select("id,domain,segment,status").eq("id", input.prospectId)
    .eq("workspace_id", ctx.workspaceId).maybeSingle();
  if (prospectError || !prospect || ["do_not_contact", "disqualified"].includes(prospect.status))
    throw new Error("Prospect is unavailable for qualification");
  if (
    !Number.isInteger(input.designScore) || input.designScore < 1 || input.designScore > 5 ||
    !Number.isInteger(input.opportunityScore) || input.opportunityScore < 1 || input.opportunityScore > 5 ||
    input.rationale.trim().length < 10 || input.rationale.length > 2000
  ) throw new Error("Complete both scores and add a reasoned evidence summary");

  const { data: offer, error: offerError } = await ctx.db.from("offers")
    .select("code,segment,price_usd_cents,estimated_internal_cost_cents")
    .eq("code", input.offerCode).eq("active", true)
    .in("segment", ["any", prospect.segment]).maybeSingle();
  if (offerError || !offer) throw new Error("Select an active offer for this prospect segment");

  const { data: channels, error: channelError } = await ctx.db.from("contact_channels")
    .select("value,kind,source_url").eq("workspace_id", ctx.workspaceId).eq("prospect_id", input.prospectId);
  if (channelError) throw new Error("Contact evidence could not be verified");
  const email = (channels ?? []).find((channel) => channel.kind === "email");
  if (!email) throw new Error("Add a published business email and its source before qualifying this prospect");
  const emailSource = requirePublicHttpsUrl(String(email.source_url));
  const emailSourceHost = emailSource.hostname.toLowerCase().replace(/^www\./, "");
  const prospectDomain = String(prospect.domain).toLowerCase().replace(/^www\./, "");
  if (emailSourceHost !== prospectDomain && !emailSourceHost.endsWith("." + prospectDomain))
    throw new Error("The published email must be evidenced on the company's own website");

  const suppressionValues = [
    String(prospect.domain).toLowerCase(), String(email.value).toLowerCase(),
    String(email.value).split("@")[1] ?? "",
  ];
  const { data: suppression, error: suppressionError } = await ctx.db.from("suppression_list")
    .select("id").eq("workspace_id", ctx.workspaceId).in("value", suppressionValues)
    .limit(1).maybeSingle();
  if (suppressionError) throw new Error("Suppression list could not be checked");
  if (suppression) throw new Error("Prospect or email is suppressed and cannot be qualified");

  const qualification = scoreProspectQualification({
    designScore: input.designScore,
    opportunityScore: input.opportunityScore,
    offerSegment: offer.segment,
    prospectSegment: prospect.segment,
    priceUsdCents: offer.price_usd_cents,
    estimatedInternalCostCents: offer.estimated_internal_cost_cents,
  });
  const { fitScore, total, qualified } = qualification;

  const { error: scoreError } = await ctx.db.from("qualification_scores").upsert({
    prospect_id: input.prospectId, workspace_id: ctx.workspaceId,
    design_score: input.designScore, opportunity_score: input.opportunityScore,
    fit_score: fitScore, rationale: input.rationale.trim(), model: "owner_review_v1",
  }, { onConflict: "prospect_id" });
  if (scoreError) throw new Error("Prospect qualification score could not be saved");

  const { error: updateError } = await ctx.db.from("prospects").update({
    proposed_offer: offer.code,
    status: qualified ? "qualified" : "new",
    next_action: qualified
      ? "Review the spec-demo brief before queueing the next production step."
      : "Improve evidence, opportunity score or offer margin before qualification.",
  }).eq("id", input.prospectId).eq("workspace_id", ctx.workspaceId);
  if (updateError) throw new Error("Prospect score saved but status needs reconciliation");

  await appendConsoleEvent(ctx.db, {
    workspaceId: ctx.workspaceId, actor: "user:" + ctx.userId, entity: "prospect",
    entityId: input.prospectId,
    type: qualified ? "prospect.qualified_by_owner" : "prospect.scored_by_owner",
    payload: { total, fitScore, offerCode: offer.code, qualified },
  });
  return { total, fitScore, status: qualified ? "qualified" as const : "new" as const };
}
