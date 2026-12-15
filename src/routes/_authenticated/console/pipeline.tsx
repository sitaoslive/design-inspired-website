import { ProjectIntakePanel } from "@/components/console/ProjectIntakePanel";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Clock, ExternalLink, Printer, RefreshCw, Send, Square } from "lucide-react";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  createProposalCheckoutFn,
  generateProjectPortalLinkFn,
  getPipelineFn,
  markProspectLostFn,
  reconcilePaymentsFn,
  toggleProjectTimerFn,
} from "@/lib/console.functions";
import { formatUsdFromCents } from "@/domain/pricing";
import { buildSixSlideProposal, type ProposalSlide } from "@/domain/proposal";
import { revenueOfferMargin } from "@/domain/revenue-agent";

export const Route = createFileRoute("/_authenticated/console/pipeline")({
  component: PipelinePage,
});

function PipelinePage() {
  const qc = useQueryClient();
  const [selectedProspectId, setSelectedProspectId] = useState<string | null>(null);
  const [offerCode, setOfferCode] = useState("wow_reel");
  const [applyWowCredit, setApplyWowCredit] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [proposalSlides, setProposalSlides] = useState<ProposalSlide[] | null>(null);

  const pipelineQuery = useQuery({
    queryKey: ["console-pipeline"],
    queryFn: async () => {
      const headers = await getConsoleAuthHeaders();
      return getPipelineFn({ headers });
    },
  });

  const proposalMut = useMutation({
    mutationFn: async () => {
      if (!selectedProspectId) throw new Error("Select a prospect");
      const headers = await getConsoleAuthHeaders();
      return createProposalCheckoutFn({
        data: {
          prospectId: selectedProspectId,
          offerCode,
          applyWowCredit,
          origin: window.location.origin,
        },
        headers,
      });
    },
    onSuccess: async (res) => {
      const prospect = replied.find((r) => r.id === selectedProspectId);
      const scope = res.scope;
      if (prospect) {
        const netCents = scope.priceCents - scope.creditCents;
        setProposalSlides(
          buildSixSlideProposal({
            companyName: prospect.company_name,
            domain: prospect.domain,
            visibleOpportunity: null,
            offerName: scope.offerName,
            description: scope.description,
            deliverables: scope.deliverables,
            intakeRequirements: scope.intakeRequirements,
            billing: scope.billing,
            netPriceFormatted: formatUsdFromCents(netCents),
            deliveryDays: scope.deliveryDays,
            revisionRounds: scope.revisionRounds,
            checkoutUrl: res.checkoutUrl,
          }),
        );
      }
      setSelectedProspectId(null);
      setFeedback(
        res.checkoutUrl
          ? `Proposal & Stripe Checkout created: ${res.checkoutUrl}`
          : "Proposal deal created (set stripe_price_id on offer to auto-generate Checkout link).",
      );
      await qc.invalidateQueries({ queryKey: ["console-pipeline"] });
    },
    onError: (err) => setFeedback(err.message),
  });

  const lostMut = useMutation({
    mutationFn: async (prospectId: string) => {
      const headers = await getConsoleAuthHeaders();
      return markProspectLostFn({ data: { prospectId, reason: "not_interested" }, headers });
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["console-pipeline"] });
    },
  });

  const reconcileMut = useMutation({
    mutationFn: async () => {
      const headers = await getConsoleAuthHeaders();
      return reconcilePaymentsFn({ headers });
    },
    onSuccess: async (res) => {
      setFeedback(
        `Checked ${res.checked} pending checkouts; fulfilled ${res.inserted}. ${res.needsReview} require further reconciliation.`,
      );
      await qc.invalidateQueries({ queryKey: ["console-pipeline"] });
    },
  });

  const timerMut = useMutation({
    mutationFn: async (input: { projectId: string; action: "start" | "stop" }) => {
      const headers = await getConsoleAuthHeaders();
      return toggleProjectTimerFn({ data: input, headers });
    },
    onSuccess: (_res, vars) => {
      setFeedback(`Project timer ${vars.action === "start" ? "started" : "stopped"}.`);
    },
  });

  const portalMut = useMutation({
    mutationFn: async (projectId: string) => {
      const headers = await getConsoleAuthHeaders();
      return generateProjectPortalLinkFn({
        data: { projectId, origin: window.location.origin },
        headers,
      });
    },
    onSuccess: (res) => {
      setFeedback(`Client Portal Link (90d): ${res.portalUrl}`);
    },
  });

  if (pipelineQuery.isError || !pipelineQuery.data) {
    return (
      <section className="rounded-2xl border border-border bg-card p-6">
        <h2 className="font-display text-2xl">Deal &amp; Delivery Pipeline</h2>
        {pipelineQuery.isError ? (
          <>
            <p role="alert" className="mt-3 text-sm text-destructive">
              Commercial records unavailable. No totals or checkout actions can be verified.
            </p>
            <button
              type="button"
              onClick={() => void pipelineQuery.refetch()}
              disabled={pipelineQuery.isFetching}
              className="mt-4 rounded-full border border-border px-4 py-2 text-sm"
            >
              Retry connection
            </button>
          </>
        ) : (
          <p role="status" className="mt-3 text-sm text-muted-foreground">
            Loading verified commercial records…
          </p>
        )}
      </section>
    );
  }

  const data = pipelineQuery.data;
  const offers = data?.offers ?? [];
  const replied = data?.repliedProspects ?? [];
  const deals = data?.deals ?? [];
  const projects = data?.projects ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-2xl">Deal & Delivery Pipeline</h2>
        <button
          type="button"
          onClick={() => reconcileMut.mutate()}
          disabled={reconcileMut.isPending}
          className="inline-flex items-center gap-2 rounded-full border border-border px-4 py-2 text-xs font-bold uppercase tracking-wider hover:border-primary"
        >
          <RefreshCw className="size-3.5" />
          {reconcileMut.isPending ? "Reconciling…" : "Reconcile pending Stripe checkouts"}
        </button>
      </div>

      {feedback && (
        <div className="rounded-xl border border-primary/50 bg-card px-4 py-3 text-sm break-all">
          {feedback}
        </div>
      )}

      {selectedProspectId && (
        <div className="rounded-2xl border border-primary bg-card p-5 space-y-4">
          <h3 className="font-display text-xl">Create Proposal & Stripe Checkout</h3>
          <div className="grid gap-3 md:grid-cols-2">
            <select
              value={offerCode}
              onChange={(e) => setOfferCode(e.target.value)}
              className="rounded-xl border border-border bg-background px-3 py-2 text-sm"
            >
              {offers.map((o) => (
                <option key={o.code} value={o.code}>
                  {o.name} ({formatUsdFromCents(o.price_usd_cents)} · {o.billing})
                </option>
              ))}
            </select>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={applyWowCredit}
                disabled
                onChange={(e) => setApplyWowCredit(e.target.checked)}
              />
              WOW Reel upgrade credit — paused until verified single-use eligibility
            </label>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={
                proposalMut.isPending ||
                pipelineQuery.isFetching ||
                !offers.some((o) => o.code === offerCode)
              }
              onClick={() => proposalMut.mutate()}
              className="inline-flex items-center gap-1.5 rounded-full bg-primary px-5 py-2 text-xs font-bold uppercase tracking-wider text-primary-foreground"
            >
              <Send className="size-3.5" /> Generate Checkout
            </button>
            <button
              type="button"
              onClick={() => setSelectedProspectId(null)}
              className="rounded-full border border-border px-4 py-2 text-xs"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-4">
        <div className="rounded-2xl border border-border bg-card p-4">
          <p className="eyebrow">— Replied ({replied.length})</p>
          <div className="mt-3 space-y-2">
            {replied.map((r) => (
              <div key={r.id} className="rounded-xl border border-border bg-background p-3">
                <p className="font-medium text-sm">{r.company_name}</p>
                <p className="text-xs text-muted-foreground">{r.domain}</p>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedProspectId(r.id)}
                    className="rounded-full bg-primary px-3 py-1 text-[11px] font-bold text-primary-foreground"
                  >
                    Prepare Proposal
                  </button>
                  <button
                    type="button"
                    onClick={() => lostMut.mutate(r.id)}
                    className="rounded-full border border-border px-2.5 py-1 text-[11px] text-muted-foreground"
                  >
                    Lost
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {(["proposal_sent", "checkout_sent", "won"] as const).map((stage) => {
          const stageDeals = deals.filter((d) => d.stage === stage);
          return (
            <div key={stage} className="rounded-2xl border border-border bg-card p-4">
              <p className="eyebrow">
                — {stage.replace("_", " ")} ({stageDeals.length})
              </p>
              <div className="mt-3 space-y-2">
                {stageDeals.map((d) => (
                  <div key={d.id} className="rounded-xl border border-border bg-background p-3">
                    <p className="font-medium text-sm">{d.company_name}</p>
                    <p className="text-xs text-primary">
                      {d.offer_code} · {formatUsdFromCents(d.amount_usd_cents - d.credit_usd_cents)}
                    </p>
                    {d.checkout_url && (
                      <a
                        href={d.checkout_url}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-2 inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-primary"
                      >
                        Checkout link <ExternalLink className="size-3" />
                      </a>
                    )}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <div className="rounded-2xl border border-border bg-card p-5">
        <p className="eyebrow">— Active Delivery Projects ({projects.length})</p>
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          {projects.map((pr) => (
            <div key={pr.id} className="rounded-xl border border-border bg-background p-3">
              <p className="font-medium text-sm">{pr.client_name}</p>
              <p className="text-xs text-muted-foreground">
                {pr.offer_code} · {pr.status} · Revisions {pr.revision_rounds_used}/
                {pr.revision_rounds_included}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => timerMut.mutate({ projectId: pr.id, action: "start" })}
                  className="inline-flex items-center gap-1 rounded-full border border-primary px-2.5 py-1 text-[11px] text-primary"
                >
                  <Clock className="size-3" /> Start Timer
                </button>
                <button
                  type="button"
                  onClick={() => timerMut.mutate({ projectId: pr.id, action: "stop" })}
                  className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1 text-[11px] text-muted-foreground"
                >
                  <Square className="size-3" /> Stop
                </button>
                <button
                  type="button"
                  onClick={() => portalMut.mutate(pr.id)}
                  className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1 text-[11px] hover:border-primary"
                >
                  Portal Link
                </button>
              </div>
              <ProjectIntakePanel projectId={pr.id} />
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-2xl border border-border bg-card p-5">
        <p className="eyebrow">
          — Clients &amp; Upgrade Opportunities ({pipelineQuery.data?.clients.length ?? 0})
        </p>
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          {(pipelineQuery.data?.clients ?? []).length === 0 ? (
            <p className="text-xs text-muted-foreground">No paying clients recorded yet.</p>
          ) : (
            pipelineQuery.data?.clients.map((cl) => (
              <div
                key={cl.id}
                className="rounded-xl border border-border bg-background p-3 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="font-medium text-sm">{cl.name}</p>
                  {cl.wowUpgradeEligible && (
                    <span className="rounded-full bg-primary/20 px-2 py-0.5 font-mono text-[10px] text-primary">
                      WOW $497 UPGRADE
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">{cl.email}</p>
                <p className="font-mono text-xs text-primary">
                  Paid: {formatUsdFromCents(cl.totalPaidCents)} · Projects: {cl.projectCount}
                </p>
              </div>
            ))
          )}
        </div>
      </div>

      <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
        <p className="eyebrow">— Active Service Catalogue &amp; Estimated Margins</p>
        <div className="grid gap-3 md:grid-cols-4">
          {offers.map((svc) => {
            const margin = revenueOfferMargin({
              code: svc.code,
              name: svc.name,
              priceUsdCents: svc.price_usd_cents,
              estimatedInternalCostCents: svc.estimated_internal_cost_cents ?? null,
            });
            return (
              <div
                key={svc.code}
                className="rounded-xl border border-border bg-background p-3 text-xs space-y-1"
              >
                <p className="font-semibold text-sm">{svc.name}</p>
                <p className="text-primary">
                  {formatUsdFromCents(svc.price_usd_cents)} ·{" "}
                  {svc.billing === "monthly" ? "Monthly" : "One-time"}
                </p>
                <p className="text-muted-foreground">
                  {svc.estimated_internal_cost_cents == null
                    ? "Delivery cost not entered"
                    : `Est. cost: ${formatUsdFromCents(svc.estimated_internal_cost_cents)} · ${margin}% estimated margin`}
                </p>
                <p>{svc.revision_rounds} revision rounds</p>
              </div>
            );
          })}
        </div>
      </div>

      {proposalSlides && (
        <div className="rounded-2xl border border-primary/50 bg-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-2xl">6-Slide Proposal Deck</h3>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-1.5 text-xs font-bold uppercase text-primary-foreground"
              >
                <Printer className="size-3.5" /> Print / Export PDF
              </button>
              <button
                type="button"
                onClick={() => setProposalSlides(null)}
                className="rounded-full border border-border px-3 py-1.5 text-xs"
              >
                Close
              </button>
            </div>
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            {proposalSlides.map((slide) => (
              <div
                key={slide.slideNumber}
                className="rounded-xl border border-border bg-background p-4"
              >
                <p className="font-mono text-[11px] text-primary">SLIDE {slide.slideNumber}</p>
                <p className="mt-1 font-display text-lg">{slide.title}</p>
                <p className="text-xs text-muted-foreground">{slide.subtitle}</p>
                <ul className="mt-2 list-disc pl-4 space-y-1 text-xs">
                  {slide.bullets.map((b) => (
                    <li key={b}>{b}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
