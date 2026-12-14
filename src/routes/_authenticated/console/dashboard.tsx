import { TrinityGrowthPanel } from "@/components/console/TrinityGrowthPanel";
import { CommercialExecutionPanel } from "@/components/console/CommercialExecutionPanel";
import { DailyOperationsPanel } from "@/components/console/DailyOperationsPanel";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { AlertCircle } from "lucide-react";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import { getDashboardFn } from "@/lib/console.functions";
import { getSaasFunnelSummaryFn } from "@/lib/customer-projects.functions";
import { formatUsdFromCents, MONTHLY_REVENUE_TARGET_CENTS } from "@/domain/pricing";
import { analyzeRevenueGap, planRevenueRecovery } from "@/domain/revenue-agent";

export const Route = createFileRoute("/_authenticated/console/dashboard")({
  component: ConsoleDashboardPage,
});

function ConsoleDashboardPage() {
  const query = useQuery({
    queryKey: ["console-dashboard"],
    queryFn: async () => {
      const headers = await getConsoleAuthHeaders();
      return getDashboardFn({ headers });
    },
  });

  const funnelQuery = useQuery({
    queryKey: ["console-saas-funnel"],
    queryFn: async () => {
      const headers = await getConsoleAuthHeaders();
      return getSaasFunnelSummaryFn({ headers });
    },
  });

  const [capacity, setCapacity] = useState<Record<string, number>>({});
  const funnel = funnelQuery.data;

  const data = query.data;
  const demosSent = data?.demosSentTotal ?? 0;
  const replies = data?.repliesTotal ?? 0;
  const won = data?.dealsWonTotal ?? 0;

  const replyRate = demosSent > 0 ? (replies / demosSent) * 100 : 0;
  const replyToPaidRate = replies > 0 ? (won / replies) * 100 : 0;
  const showLowReplyCallout = demosSent >= 50 && replyRate < 5;
  const revAgent = analyzeRevenueGap({
    collectedMonthCents: data?.revenueThisMonthCents ?? 0,
    activeMrrCents: data?.mrrCents ?? 0,
    repliesWaiting: data?.repliesWaiting ?? 0,
    wowUpgradeEligibleCount: 0,
    targetCents: data?.targetCents ?? MONTHLY_REVENUE_TARGET_CENTS,
    catalogue: data?.catalogue ?? [],
  });

  const scenario = data
    ? planRevenueRecovery({
        gapCents: revAgent.gapCents,
        availableUnits: capacity,
        catalogue: data.catalogue,
      })
    : null;
  if (query.isPending)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Loading workspace financial data…
      </p>
    );
  if (query.isError || !data)
    return (
      <div role="alert" className="rounded-xl border border-border bg-card p-5">
        <p>Financial data unavailable.</p>
        <button
          type="button"
          onClick={() => void query.refetch()}
          className="mt-3 text-primary underline"
        >
          Retry
        </button>
      </div>
    );
  return (
    <div className="space-y-6">
      <TrinityGrowthPanel />
      <DailyOperationsPanel />
      <CommercialExecutionPanel />
      <div className="grid gap-4 md:grid-cols-5">
        <div className="rounded-2xl border border-border bg-card p-5">
          <p className="eyebrow">— Revenue (Month)</p>
          <p className="mt-2 font-display text-3xl text-primary">
            {formatUsdFromCents(data?.revenueThisMonthCents ?? 0)}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Target: {formatUsdFromCents(revAgent.targetCents)}
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-5">
          <p className="eyebrow">— Active MRR</p>
          <p className="mt-2 font-display text-3xl">{formatUsdFromCents(data?.mrrCents ?? 0)}</p>
          {!!data?.unpricedSubscriptions && (
            <p className="text-xs text-muted-foreground">
              {data.unpricedSubscriptions} legacy subscriptions have unknown contracted prices;
              excluded from MRR.
            </p>
          )}
        </div>
        <div className="rounded-2xl border border-border bg-card p-5">
          <p className="eyebrow">— Demos Sent (90d)</p>
          <p className="mt-2 font-display text-3xl">{demosSent}</p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-5">
          <p className="eyebrow">— Reply Rate</p>
          <p className="mt-2 font-display text-3xl">{replyRate.toFixed(1)}%</p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-5">
          <p className="eyebrow">— Reply-to-Paid</p>
          <p className="mt-2 font-display text-3xl">{replyToPaidRate.toFixed(1)}%</p>
        </div>
      </div>

      {showLowReplyCallout && (
        <div className="flex items-center gap-3 rounded-xl border border-primary bg-primary/10 px-4 py-3 text-sm">
          <AlertCircle className="size-4 text-primary" />
          <span>Reply rate under 5% after 50 demos → change the demo format.</span>
        </div>
      )}

      {/* Autonomous Revenue Agent ($40,000/mo Target) */}
      <div className="rounded-2xl border border-primary/40 bg-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="eyebrow">— Autonomous Revenue Agent</p>
            <h3 className="mt-1 font-display text-2xl">
              {formatUsdFromCents(revAgent.targetCents)} Monthly Target · Gap:{" "}
              <span className="text-primary">{formatUsdFromCents(revAgent.gapCents)}</span>
            </h3>
          </div>
          <span className="rounded-full border border-primary/50 bg-background px-4 py-1.5 font-mono text-xs text-primary">
            Attainment: {revAgent.attainmentPct}%
          </span>
        </div>
        <div className="grid gap-3 md:grid-cols-4">
          {revAgent.recommendedMix.map((m) => (
            <div key={m.code} className="rounded-xl border border-border bg-background p-3 text-xs">
              <p className="font-semibold">{m.name}</p>
              <p className="mt-1 font-mono text-primary">
                {m.unitsNeeded} deals if using only this offer ·{" "}
                {m.marginPct === null
                  ? "Cost estimate required"
                  : `${m.marginPct}% estimated margin`}
              </p>
            </div>
          ))}
        </div>
        <ul className="space-y-1 text-xs text-muted-foreground">
          {revAgent.recoveryActions.map((act) => (
            <li key={act}>• {act}</li>
          ))}
        </ul>
      </div>

      <section className="rounded-2xl border border-border bg-card p-5 space-y-4">
        <p className="eyebrow">— Revenue recovery planner</p>
        <h3 className="font-display text-2xl">Plan within your delivery capacity</h3>
        <p className="text-xs text-muted-foreground">
          Enter the number of additional projects your team can deliver this month. These are
          planning assumptions, not booked sales. No outreach or payment is triggered. Services
          without an estimated delivery cost are excluded from margin-constrained recovery. Enter
          costs under Business Settings & Pricing.
        </p>
        <div className="grid gap-3 md:grid-cols-2">
          {data.catalogue.map((offer) => (
            <label key={offer.code} className="block rounded-xl border border-border p-3 text-sm">
              {offer.name}
              <input
                type="number"
                min={0}
                max={10000}
                step={1}
                value={capacity[offer.code] ?? 0}
                onChange={(e) =>
                  setCapacity((prev) => ({
                    ...prev,
                    [offer.code]: Math.min(
                      10000,
                      Math.max(0, Math.floor(Number(e.target.value) || 0)),
                    ),
                  }))
                }
                className="mt-2 w-full rounded-lg border border-border bg-background p-2"
              />
            </label>
          ))}
        </div>
        {scenario && (
          <div className="space-y-2 text-sm">
            <p>
              Potential revenue:{" "}
              <strong>{formatUsdFromCents(scenario.potentialRevenueCents)}</strong> · Remaining gap:{" "}
              <strong>{formatUsdFromCents(scenario.uncoveredGapCents)}</strong>
            </p>
            {scenario.allocations.map((row) => (
              <p key={row.code}>
                {data.catalogue.find((o) => o.code === row.code)?.name}: {row.units} projects ·{" "}
                {formatUsdFromCents(row.potentialRevenueCents)} potential revenue ·{" "}
                {formatUsdFromCents(row.estimatedCostCents)} estimated internal cost
              </p>
            ))}
            <p className="text-xs text-muted-foreground">
              Scenario only. Owner approval required before any sales action.
            </p>
          </div>
        )}
      </section>
      <div className="grid gap-6 md:grid-cols-2">
        <div className="rounded-2xl border border-border bg-card p-5">
          <p className="eyebrow">— Revenue by Offer (This Month)</p>
          <div className="mt-4 space-y-2">
            {(data?.revenueByOffer ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">No payments recorded this month yet.</p>
            ) : (
              data?.revenueByOffer.map((row) => (
                <div
                  key={row.offer_code}
                  className="flex items-center justify-between rounded-xl border border-border bg-background px-4 py-2.5 text-sm"
                >
                  <span>
                    {row.offer_code} ({row.count})
                  </span>
                  <div className="text-right">
                    <strong className="text-primary">
                      {formatUsdFromCents(row.revenue_cents)}
                    </strong>
                    {row.effective_hourly_cents !== null && (
                      <span className="ml-2 font-mono text-xs text-muted-foreground">
                        ({formatUsdFromCents(row.effective_hourly_cents)}/hr)
                      </span>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-border bg-card p-5">
          <p className="eyebrow">— Recent Daily Activity</p>
          <div className="mt-4 max-h-64 space-y-2 overflow-y-auto">
            {(data?.dailyMetrics ?? [])
              .slice(-14)
              .toReversed()
              .map((d) => (
                <div
                  key={d.day}
                  className="flex items-center justify-between rounded-xl border border-border bg-background px-3 py-2 text-xs"
                >
                  <span className="font-mono">{d.day}</span>
                  <span>
                    Demos: {d.demos_approved} · Sent: {d.messages_sent} · Replies: {d.replies} ·
                    Won: {d.deals_won}
                  </span>
                </div>
              ))}
          </div>
        </div>
      </div>

      {/* Customer SaaS Funnel & Plan Analytics */}
      <div className="rounded-2xl border border-border bg-card p-5 space-y-5">
        <div>
          <p className="eyebrow">— Customer SaaS Funnel & Plan Analytics</p>
          <h3 className="mt-1 font-display text-2xl">Planner, Sign-Ups & Plan Switches</h3>
        </div>
        <div className="grid gap-4 md:grid-cols-4">
          <div className="rounded-xl border border-border bg-background p-4">
            <p className="eyebrow">Planner Visitors</p>
            <p className="mt-2 font-display text-3xl text-primary">{funnel?.plannerVisits ?? 0}</p>
          </div>
          <div className="rounded-xl border border-border bg-background p-4">
            <p className="eyebrow">Plans Generated</p>
            <p className="mt-2 font-display text-3xl">{funnel?.plansGenerated ?? 0}</p>
          </div>
          <div className="rounded-xl border border-border bg-background p-4">
            <p className="eyebrow">Plan Switches</p>
            <p className="mt-2 font-display text-3xl">{funnel?.planSwitches ?? 0}</p>
          </div>
          <div className="rounded-xl border border-border bg-background p-4">
            <p className="eyebrow">Users with saved plan selections</p>
            <p className="mt-2 font-display text-3xl">
              {(funnel?.activeSelectionsByPlan["spark"] ?? 0) +
                (funnel?.activeSelectionsByPlan["director"] ?? 0) +
                (funnel?.activeSelectionsByPlan["studio"] ?? 0)}
            </p>
          </div>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {(["spark", "director", "studio"] as const).map((slug) => (
            <div key={slug} className="rounded-xl border border-border bg-background p-4">
              <p className="eyebrow">{slug} plan</p>
              <p className="mt-2 text-sm">
                Sign-ups:{" "}
                <strong className="text-primary">{funnel?.signupsByPlan[slug] ?? 0}</strong> · Saved
                selections: <strong>{funnel?.activeSelectionsByPlan[slug] ?? 0}</strong>
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Contact & Support Inquiries */}
      <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
        <div>
          <p className="eyebrow">— Customer Support &amp; Contact Inquiries</p>
          <h3 className="mt-1 font-display text-2xl">
            Recent Inquiries ({data?.supportInquiries.length ?? 0})
          </h3>
        </div>
        {(data?.supportInquiries ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No support or contact inquiries recorded yet.
          </p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {data?.supportInquiries.map((inq) => (
              <div
                key={inq.id}
                className="rounded-xl border border-border bg-background p-4 text-xs space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono uppercase text-primary">{inq.topic}</span>
                  <span className="font-mono text-muted-foreground">
                    {inq.created_at.slice(0, 10)}
                  </span>
                </div>
                <p className="font-semibold text-sm">
                  {inq.name} · <span className="text-muted-foreground">{inq.email}</span>
                </p>
                <p className="text-muted-foreground">{inq.message}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
