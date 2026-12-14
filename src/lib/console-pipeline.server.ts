import {getRequest} from "@tanstack/react-start/server";
import {serviceScopeSnapshotSchema,type ServiceScopeSnapshot} from "@/domain/proposal";
import { getCommercialSettings } from "@/services/commercial-settings.server";
import type { RevenueOffer } from "@/domain/revenue-agent";
import {
  appendConsoleEvent,
  isMissingTableError,
  requireWorkspaceMember,
} from "@/services/supabase-console.server";
import { createStripeCheckoutSession, retrieveStripeCheckout } from "@/services/stripe.server";
import {
  calculateEffectiveHourlyRateCents,
  calculateNetDealCents,
  WOW_REEL_UPGRADE_CREDIT_CENTS,
} from "@/domain/pricing";
import { moveDeal, moveProspect, type LostReason, type ProspectStatus } from "@/domain/transitions";
import type { DailyMetricRow, DealRow, OfferRow, ProjectRow } from "@/lib/console-types";

export interface ClientOverviewRow {
  id: string;
  name: string;
  email: string;
  totalPaidCents: number;
  projectCount: number;
  wowUpgradeEligible: boolean;
}

export async function getPipelineData(): Promise<{
  offers: OfferRow[];
  repliedProspects: Array<{ id: string; company_name: string; domain: string; updated_at: string }>;
  deals: Array<DealRow & { company_name: string }>;
  projects: Array<ProjectRow & { client_name: string }>;
  clients: ClientOverviewRow[];
}> {
  const ctx = await requireWorkspaceMember();
  const [
    { data: offers, error },
    { data: replied },
    { data: deals },
    { data: projects },
    { data: clients },
    { data: payments },
  ] = await Promise.all([
    ctx.db.from("offers").select("*").eq("active", true).order("price_usd_cents"),
    ctx.db
      .from("prospects")
      .select("id, company_name, domain, updated_at")
      .eq("workspace_id", ctx.workspaceId)
      .eq("status", "replied")
      .order("updated_at", { ascending: true }),
    ctx.db
      .from("deals")
      .select("*, prospects(company_name)")
      .eq("workspace_id", ctx.workspaceId)
      .in("stage", ["proposal_sent", "checkout_sent", "won"])
      .order("updated_at", { ascending: false }),
    ctx.db
      .from("projects")
      .select("*, clients(name)")
      .eq("workspace_id", ctx.workspaceId)
      .in("status", ["onboarding", "in_production", "in_review", "revision", "delivered"])
      .order("updated_at", { ascending: false }),
    ctx.db
      .from("clients")
      .select("id, name, email")
      .eq("workspace_id", ctx.workspaceId)
      .order("created_at", { ascending: false })
      .limit(50),
    ctx.db
      .from("payments")
      .select("client_id, offer_code, amount_usd_cents, refunded_usd_cents, paid_at")
      .eq("workspace_id", ctx.workspaceId)
      .limit(200),
  ]);

  if (error) {
    if (isMissingTableError(error)) {
      return { offers: [], repliedProspects: [], deals: [], projects: [], clients: [] };
    }
    throw new Error(error.message);
  }

  return {
    offers: (offers ?? []).filter((o): o is OfferRow => Boolean(o && typeof o.code === "string")),
    repliedProspects: (replied ?? []).map((r) => ({
      id: String(r.id),
      company_name: String(r.company_name),
      domain: String(r.domain),
      updated_at: String(r.updated_at),
    })),
    deals: (deals ?? []).map((d) => {
      const p =
        typeof d.prospects === "object" && d.prospects !== null && "company_name" in d.prospects
          ? String(d.prospects.company_name)
          : "Unknown";
      return {
        id: String(d.id),
        workspace_id: String(d.workspace_id),
        prospect_id: String(d.prospect_id),
        offer_code: String(d.offer_code),
        amount_usd_cents: Number(d.amount_usd_cents),
        credit_usd_cents: Number(d.credit_usd_cents),
        stage: d.stage,
        stripe_checkout_session_id: d.stripe_checkout_session_id
          ? String(d.stripe_checkout_session_id)
          : null,
        checkout_url: d.checkout_url ? String(d.checkout_url) : null,
        lost_reason: d.lost_reason ? String(d.lost_reason) : null,
        won_at: d.won_at ? String(d.won_at) : null,
        created_at: String(d.created_at),
        updated_at: String(d.updated_at),
        company_name: p,
      };
    }),
    projects: (projects ?? []).map((pr) => {
      const c =
        typeof pr.clients === "object" && pr.clients !== null && "name" in pr.clients
          ? String(pr.clients.name)
          : "Client";
      return {
        id: String(pr.id),
        workspace_id: String(pr.workspace_id),
        client_id: String(pr.client_id),
        deal_id: pr.deal_id ? String(pr.deal_id) : null,
        subscription_id: pr.subscription_id ? String(pr.subscription_id) : null,
        offer_code: String(pr.offer_code),
        status: pr.status,
        due_on: pr.due_on ? String(pr.due_on) : null,
        revision_rounds_included: Number(pr.revision_rounds_included),
        revision_rounds_used: Number(pr.revision_rounds_used),
        portal_token_hash: pr.portal_token_hash ? String(pr.portal_token_hash) : null,
        portal_token_expires_at: pr.portal_token_expires_at
          ? String(pr.portal_token_expires_at)
          : null,
        created_at: String(pr.created_at),
        updated_at: String(pr.updated_at),
        client_name: c,
      };
    }),
    clients: (clients ?? []).map((cl) => {
      const cid = String(cl.id);
      const clientPayments = (payments ?? []).filter((p) => String(p.client_id) === cid);
      let totalPaidCents = 0;
      let hasRecentWow = false;
      let hasCampaignPack = false;
      const cutoff = Date.now() - 14 * 86400 * 1000;
      for (const p of clientPayments) {
        totalPaidCents += Number(p.amount_usd_cents ?? 0) - Number(p.refunded_usd_cents ?? 0);
        if (String(p.offer_code) === "wow_reel" && new Date(String(p.paid_at)).getTime() >= cutoff) {
          hasRecentWow = true;
        }
        if (String(p.offer_code) === "campaign_pack") {
          hasCampaignPack = true;
        }
      }
      const projectCount = (projects ?? []).filter((pr) => String(pr.client_id) === cid).length;
      return {
        id: cid,
        name: String(cl.name ?? "Client"),
        email: String(cl.email ?? ""),
        totalPaidCents,
        projectCount,
        wowUpgradeEligible: hasRecentWow && !hasCampaignPack,
      };
    }),
  };
}

export interface ConsoleSearchHit {
  kind: "prospect" | "client" | "brain" | "goal";
  id: string;
  title: string;
  subtitle: string;
  route: "/console/prospects" | "/console/pipeline" | "/console/brain";
}

export async function searchConsoleWorkspace(queryText: string): Promise<ConsoleSearchHit[]> {
  const ctx = await requireWorkspaceMember();
  const q = queryText.trim();
  if (!q) return [];
  const pattern = `%${q}%`;

  const [{ data: prospects }, { data: clients }, { data: brain }, { data: goals }] =
    await Promise.all([
      ctx.db
        .from("prospects")
        .select("id, company_name, domain, status")
        .eq("workspace_id", ctx.workspaceId)
        .ilike("company_name", pattern)
        .limit(5),
      ctx.db
        .from("clients")
        .select("id, name, email")
        .eq("workspace_id", ctx.workspaceId)
        .ilike("name", pattern)
        .limit(5),
      ctx.db
        .from("company_brain_entries")
        .select("id, title, category")
        .eq("workspace_id", ctx.workspaceId)
        .ilike("title", pattern)
        .limit(5),
      ctx.db
        .from("studio_goals")
        .select("id, title, metric, status")
        .eq("workspace_id", ctx.workspaceId)
        .ilike("title", pattern)
        .limit(5),
    ]);

  const hits: ConsoleSearchHit[] = [];
  for (const p of prospects ?? []) {
    hits.push({
      kind: "prospect",
      id: String(p.id),
      title: String(p.company_name),
      subtitle: `${String(p.domain)} · ${String(p.status)}`,
      route: "/console/prospects",
    });
  }
  for (const c of clients ?? []) {
    hits.push({
      kind: "client",
      id: String(c.id),
      title: String(c.name),
      subtitle: String(c.email),
      route: "/console/pipeline",
    });
  }
  for (const b of brain ?? []) {
    hits.push({
      kind: "brain",
      id: String(b.id),
      title: String(b.title),
      subtitle: `Company Brain · ${String(b.category)}`,
      route: "/console/brain",
    });
  }
  for (const g of goals ?? []) {
    hits.push({
      kind: "goal",
      id: String(g.id),
      title: String(g.title),
      subtitle: `Goal · ${String(g.metric)} (${String(g.status)})`,
      route: "/console/brain",
    });
  }
  return hits;
}

export async function createProposalAndCheckout(input: {
  prospectId: string;
  offerCode: string;
  applyWowCredit: boolean;
  origin: string;
}): Promise<{ dealId: string; checkoutUrl: string | null; scope:ServiceScopeSnapshot }> {
  const ctx = await requireWorkspaceMember();
  if(ctx.role!=="owner")throw new Error("Owner approval required to prepare a proposal");

  const [{ data: offer,error:offerError }, { data: prospect,error:prospectError }, { data: channel,error:channelError }] = await Promise.all([
    ctx.db.from("offers").select("*").eq("code", input.offerCode).eq("active",true).single(),
    ctx.db
      .from("prospects")
      .select("id, status, company_name")
      .eq("id", input.prospectId)
      .eq("workspace_id", ctx.workspaceId)
      .single(),
    ctx.db
      .from("contact_channels")
      .select("value")
      .eq("prospect_id", input.prospectId).eq("workspace_id",ctx.workspaceId)
      .eq("kind", "email")
      .limit(1)
      .maybeSingle(),
  ]);

  if (offerError||prospectError||channelError||!offer || !prospect) throw new Error("Active offer or prospect not found");
  if(prospect.status!=="replied")throw new Error("Only a replied prospect is eligible for a new proposal");

  const configuredOrigin=process.env["TRINITY_PUBLIC_ORIGIN"];
  const origin=new URL(configuredOrigin??getRequest()?.url??"https://invalid.invalid").origin;
  if(input.origin!==origin)throw new Error("Checkout origin does not match the trusted application origin");
  if(input.applyWowCredit)throw new Error("Upgrade credits require verified eligibility and single-use redemption; create a standard proposal for now.");
  const priceCents = Number(offer.price_usd_cents);
  const creditCents =
    input.applyWowCredit && input.offerCode === "campaign_pack"
      ? WOW_REEL_UPGRADE_CREDIT_CENTS
      : 0;
  calculateNetDealCents(priceCents, creditCents);

  const { data: deal, error: dealErr } = await ctx.db
    .from("deals")
    .insert({
      workspace_id: ctx.workspaceId,
      prospect_id: input.prospectId,
      offer_code: input.offerCode,
      amount_usd_cents: priceCents,
      credit_usd_cents: creditCents,
      stage: "proposal_sent",
    })
    .select("id,service_scope_snapshot")
    .single();

  if (dealErr || !deal) throw new Error(dealErr?.message ?? "Failed to create deal");
  const dealId = String(deal.id);
  const scope=serviceScopeSnapshotSchema.parse(deal.service_scope_snapshot);

  let stripeCustomerId:string|undefined;
  if(typeof channel?.value==="string"){
   const {data:existingClient,error:clientError}=await ctx.db.from("clients").select("stripe_customer_id").eq("workspace_id",ctx.workspaceId).eq("email",channel.value.trim().toLowerCase()).maybeSingle();
   if(clientError)throw new Error("Could not verify existing billing customer");
   if(typeof existingClient?.stripe_customer_id==="string")stripeCustomerId=existingClient.stripe_customer_id;
  }
  let checkoutUrl: string | null = null;
  if (typeof offer.stripe_price_id === "string" && offer.stripe_price_id.length > 0) {
    const session = await createStripeCheckoutSession({
      stripePriceId: offer.stripe_price_id,
      workspaceId: ctx.workspaceId,
      dealId,
      offerCode: input.offerCode,
      stripeCustomerId,
      customerEmail: typeof channel?.value === "string" ? channel.value : undefined,
      expectedPriceCents:scope.priceCents,
      successUrl: `${origin}/console/pipeline?paid=1`,
      cancelUrl: `${origin}/console/pipeline?canceled=1`,
      creditUsdCents: creditCents,
      billing: offer.billing === "monthly" ? "monthly" : "one_time",
    });

    checkoutUrl = session.url;
    const {data:saved,error:saveError}=await ctx.db
      .from("deals")
      .update({
        stage: moveDeal("proposal_sent", "checkout_sent"),
        stripe_checkout_session_id: session.sessionId,
        checkout_url: session.url,
      })
      .eq("id", dealId).eq("workspace_id",ctx.workspaceId).eq("stage","proposal_sent").select("id").maybeSingle();
    if(saveError||!saved)throw new Error("Checkout was created but could not be linked. Review the deal before retrying.");
  }

  const currentStatus: ProspectStatus = prospect.status;
  const nextStatus = moveProspect(currentStatus, "proposal_sent", { now: new Date() });
  const {error:statusError}=await ctx.db.from("prospects").update({ status: nextStatus }).eq("id", input.prospectId).eq("workspace_id",ctx.workspaceId).eq("status",currentStatus);
  if(statusError)throw new Error("Proposal recorded but prospect status needs review.");

  await appendConsoleEvent(ctx.db, {
    workspaceId: ctx.workspaceId,
    actor: `user:${ctx.userId}`,
    entity: "deal",
    entityId: dealId,
    type: "deal.proposal_sent",
    payload: { offer_code: input.offerCode, has_checkout: Boolean(checkoutUrl) },
  });

  return { dealId, checkoutUrl,scope };
}

export async function markProspectLost(
  prospectId: string,
  reason: LostReason,
): Promise<{ ok: boolean }> {
  const ctx = await requireWorkspaceMember();
  const { data: prospect } = await ctx.db
    .from("prospects")
    .select("status")
    .eq("id", prospectId)
    .eq("workspace_id", ctx.workspaceId)
    .single();

  if (!prospect) throw new Error("Prospect not found");
  const next = moveProspect(prospect.status, "lost", { lostReason: reason, now: new Date() });
  await ctx.db
    .from("prospects")
    .update({ status: next, lost_reason: reason })
    .eq("id", prospectId);

  return { ok: true };
}

export async function getDashboardData(): Promise<{
  targetCents: number;
  catalogue: RevenueOffer[];
  revenueThisMonthCents: number;
  mrrCents: number;
  unpricedSubscriptions:number;
  demosSentTotal: number;
  repliesTotal: number;
  dealsWonTotal: number;
  dailyMetrics: DailyMetricRow[];
  revenueByOffer: Array<{
    offer_code: string;
    revenue_cents: number;
    count: number;
    effective_hourly_cents: number | null;
  }>;
  supportInquiries: Array<{
    id: string;
    name: string;
    email: string;
    topic: string;
    message: string;
    created_at: string;
  }>;
}> {
  const ctx = await requireWorkspaceMember();
  const commercial = await getCommercialSettings(ctx.db,ctx.workspaceId);
  const monthStart = `${new Date().toISOString().slice(0, 7)}-01T00:00:00Z`;

  const [
    { data: metrics, error },
    { data: monthPayments, error: paymentsError },
    { data: subs, error: subscriptionsError },
    { data: timeLogs, error: timeLogsError },
    { data: inquiries, error: inquiriesError },
  ] = await Promise.all([
    ctx.db
      .from("v_daily_metrics")
      .select("*")
      .eq("workspace_id", ctx.workspaceId)
      .order("day", { ascending: true }),
    ctx.db
      .from("payments")
      .select("offer_code, amount_usd_cents, refunded_usd_cents")
      .eq("workspace_id", ctx.workspaceId)
      .gte("paid_at", monthStart),
    ctx.db
      .from("subscriptions")
      .select("offer_code, contracted_monthly_cents")
      .eq("workspace_id", ctx.workspaceId)
      .eq("status", "active"),
    ctx.db
      .from("project_time_logs")
      .select("duration_seconds, projects(offer_code)")
      .eq("workspace_id", ctx.workspaceId),
    ctx.role==="owner"&&ctx.userId===process.env["TRINITY_PLATFORM_OWNER_USER_ID"]?ctx.db
      .from("support_inquiries")
      .select("id, name, email, topic, message, created_at")
      .order("created_at", { ascending: false })
      .limit(20):Promise.resolve({data:[],error:null}),
  ]);

  if (error || paymentsError || subscriptionsError || timeLogsError || inquiriesError) throw new Error("Workspace dashboard data is unavailable");

  let revenueThisMonthCents = 0;
  const offerAgg = new Map<string, { revenue_cents: number; count: number }>();

  for (const p of monthPayments ?? []) {
    const net = Number(p.amount_usd_cents ?? 0) - Number(p.refunded_usd_cents ?? 0);
    revenueThisMonthCents += net;
    const code = String(p.offer_code);
    const prev = offerAgg.get(code) ?? { revenue_cents: 0, count: 0 };
    offerAgg.set(code, { revenue_cents: prev.revenue_cents + net, count: prev.count + 1 });
  }

  let mrrCents=0,unpricedSubscriptions=0;
  for(const s of subs??[]){if(s.contracted_monthly_cents==null)unpricedSubscriptions++;else mrrCents+=Number(s.contracted_monthly_cents);}

  const dailyMetrics: DailyMetricRow[] = (metrics ?? []).map((m) => ({
    workspace_id: String(m.workspace_id),
    day: String(m.day),
    demos_approved: Number(m.demos_approved ?? 0),
    messages_sent: Number(m.messages_sent ?? 0),
    replies: Number(m.replies ?? 0),
    deals_won: Number(m.deals_won ?? 0),
    revenue_usd_cents: Number(m.revenue_usd_cents ?? 0),
  }));

  let demosSentTotal = 0;
  let repliesTotal = 0;
  let dealsWonTotal = 0;
  for (const d of dailyMetrics) {
    demosSentTotal += d.messages_sent;
    repliesTotal += d.replies;
    dealsWonTotal += d.deals_won;
  }

  const secondsByOffer = new Map<string, number>();
  for (const log of timeLogs ?? []) {
    const p =
      typeof log.projects === "object" && log.projects !== null && "offer_code" in log.projects
        ? String(log.projects.offer_code)
        : null;
    if (p) {
      secondsByOffer.set(p, (secondsByOffer.get(p) ?? 0) + Number(log.duration_seconds ?? 0));
    }
  }

  return {
    ...commercial,
    revenueThisMonthCents,
    mrrCents,unpricedSubscriptions,
    demosSentTotal,
    repliesTotal,
    dealsWonTotal,
    dailyMetrics,
    revenueByOffer: Array.from(offerAgg.entries()).map(([offer_code, stats]) => ({
      offer_code,
      ...stats,
      effective_hourly_cents: calculateEffectiveHourlyRateCents(
        stats.revenue_cents,
        secondsByOffer.get(offer_code) ?? 0,
      ),
    })),
    supportInquiries: (inquiries ?? []).map((inq) => ({
      id: String(inq.id),
      name: String(inq.name ?? "Visitor"),
      email: String(inq.email ?? ""),
      topic: String(inq.topic ?? "general"),
      message: String(inq.message ?? ""),
      created_at: String(inq.created_at ?? ""),
    })),
  };
}

export async function runPaymentsReconciliation(): Promise<{checked:number;inserted:number;needsReview:number}> {
 const ctx=await requireWorkspaceMember();
 if(ctx.role!=="owner")throw new Error("Owner access required");
 const {data,error}=await ctx.db.from("deals").select("id,stripe_checkout_session_id").eq("workspace_id",ctx.workspaceId).in("stage",["checkout_sent","proposal_sent"]).not("stripe_checkout_session_id","is",null).order("created_at",{ascending:false}).limit(20);
 if(error)throw new Error("Could not retrieve pending checkouts");
 let inserted=0,needsReview=0;
 for(const deal of data??[]){
  try{
   const session=await retrieveStripeCheckout(String(deal.stripe_checkout_session_id));
   if(session["payment_status"]!=="paid")continue;
   const {data:result,error:applyError}=await ctx.db.rpc("apply_stripe_event",{p_event:"reconcile:"+String(session["id"]),p_kind:"checkout.session.completed",p_created:new Date(Number(session["created"])*1000).toISOString(),p_object:session});
   if(applyError||!result||result.status==="awaiting_invoice")needsReview++;
   else if(result.status==="fulfilled")inserted++;
  }catch{needsReview++;}
 }
 return {checked:data?.length??0,inserted,needsReview};
}

export async function toggleProjectTimeLog(
  projectId: string,
  action: "start" | "stop",
): Promise<{ ok: boolean }> {
  const ctx = await requireWorkspaceMember();
  const { data: project, error: projectError } = await ctx.db.from("projects").select("id").eq("id",projectId).eq("workspace_id",ctx.workspaceId).maybeSingle();
  if (projectError || !project) throw new Error("Project unavailable");
  if (action === "start") {
    const { error } = await ctx.db.from("project_time_logs").insert({
      workspace_id: ctx.workspaceId,
      project_id: projectId,
      user_id: ctx.userId,
    });
    if (error) throw new Error(error.message);
  } else {
    const { data: openLog } = await ctx.db
      .from("project_time_logs")
      .select("id")
      .eq("workspace_id", ctx.workspaceId)
      .eq("project_id", projectId)
      .eq("user_id", ctx.userId)
      .is("ended_at", null)
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (openLog) {
      await ctx.db
        .from("project_time_logs")
        .update({ ended_at: new Date().toISOString() })
        .eq("id", String(openLog.id));
    }
  }
  return { ok: true };
}

export async function generateProjectPortalLink(
  projectId: string,
  origin: string,
): Promise<{ portalUrl: string }> {
  const ctx = await requireWorkspaceMember();
  if(ctx.role!=="owner")throw new Error("Owner access required to create client links");
  const requestOrigin = getRequest()?.url;
  const trustedOrigin=process.env["TRINITY_PUBLIC_ORIGIN"] || requestOrigin;
  if(!trustedOrigin || new URL(trustedOrigin).origin!==new URL(origin).origin)throw new Error("Portal origin does not match the configured application URL");
  const appOrigin=new URL(trustedOrigin).origin;
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const rawToken = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(rawToken));
  const tokenHash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  const expiresAt = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString();

  const { data, error } = await ctx.db
    .from("projects")
    .update({
      portal_token_hash: tokenHash,
      portal_token_expires_at: expiresAt,
    })
    .eq("id", projectId)
    .eq("workspace_id", ctx.workspaceId).select("id").maybeSingle();

  if (error || !data) throw new Error("Project unavailable");
  return { portalUrl: `${appOrigin}/portal/${rawToken}` };
}
