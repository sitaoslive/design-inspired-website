import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { TrinityInboundPanel } from "./TrinityInboundPanel";
import { TrinitySocialPanel } from "./TrinitySocialPanel";
import { InstagramInsightsPanel } from "./InstagramInsightsPanel";
import { ChannelSalesPanel } from "./ChannelSalesPanel";
import { HostedAgentFactoryPanel } from "./HostedAgentFactoryPanel";
import { ClientEducationReviews } from "./ClientEducationReviews";
import { ContentAutopilotPanel } from "./ContentAutopilotPanel";
import { OperationalHealthPanel } from "./OperationalHealthPanel";
import { formatUsdFromCents } from "@/domain/pricing";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  bindTrinityHqFn,
  checkTrinityGrowthConnectionFn,
  getTrinityGrowthFn,
  stageGrowthPilotFn,
} from "@/lib/trinity-growth.functions";

type Probe = "stripe" | "ghl" | "apify";
function canProbe(provider: string): provider is Probe {
  return provider === "stripe" || provider === "ghl" || provider === "apify";
}
const connectionNames: Record<string, string> = {
  neokens: "AI brain",
  stripe: "Payments",
  ghl: "Sales CRM",
  n8n: "Automation",
  apify: "Research",
};

export function TrinityGrowthPanel() {
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const [section, setSection] = useState<"today" | "sales" | "marketing" | "clients" | "settings">(
    "today",
  );
  const key = ["trinity-hq-growth"];
  const query = useQuery({
    queryKey: key,
    queryFn: async () => getTrinityGrowthFn({ headers: await getConsoleAuthHeaders() }),
  });
  const bind = useMutation({
    mutationFn: async () => bindTrinityHqFn({ headers: await getConsoleAuthHeaders() }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  });
  const stage = useMutation({
    mutationFn: async (code: string) =>
      stageGrowthPilotFn({ headers: await getConsoleAuthHeaders(), data: { code } }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: key });
      await qc.invalidateQueries({ queryKey: ["admin-settings"] });
    },
  });
  const check = useMutation({
    mutationFn: async (provider: Probe) =>
      checkTrinityGrowthConnectionFn({
        headers: await getConsoleAuthHeaders(),
        data: { provider },
      }),
  });
  const data = query.data;
  if (data?.binding === "not_platform_owner") return null;
  return (
    <section className="space-y-4 rounded-2xl border border-primary/40 bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="eyebrow">— Trinity HQ / Grow our own business</p>
          <h2 className="mt-1 font-display text-3xl">Your revenue command center</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            One place to prepare our offers, connect the essential tools and move real opportunities
            toward paid delivery.
          </p>
        </div>
        <Link
          to="/console/trinity"
          className="rounded-full bg-primary px-5 py-2.5 text-xs font-bold text-primary-foreground"
        >
          Talk to TRINITY
        </Link>
      </div>
      {query.isPending && (
        <p role="status" className="text-sm">
          Checking HQ setup…
        </p>
      )}
      {query.isError && (
        <p role="alert" className="text-sm text-destructive">
          {query.error.message}
        </p>
      )}
      {data?.binding === "owner_setup_required" && (
        <p className="text-sm text-muted-foreground">
          Ask your deployment administrator to set TRINITY_PLATFORM_OWNER_USER_ID in server secrets.
          The private HQ cannot be assigned until the platform owner is verified.
        </p>
      )}
      {data?.binding === "different_workspace" && (
        <p className="text-sm text-muted-foreground">
          Your private HQ is already assigned to another workspace. Switch to it before using
          Trinity's internal commercial playbook.
        </p>
      )}
      {data?.binding === "unbound" && (
        <div className="space-y-3 rounded-xl border border-border bg-background p-4">
          <p className="text-sm">
            Assign only your own Trinity AI + Trinity Ad workspace as HQ. This one-time assignment
            does not connect customer workspaces or launch any campaigns.
          </p>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={confirm}
              onChange={(e) => setConfirm(e.target.checked)}
            />
            This is my private Trinity business, not a customer workspace.
          </label>
          <button
            type="button"
            disabled={!confirm || bind.isPending}
            onClick={() => bind.mutate()}
            className="rounded-full bg-primary px-4 py-2 text-xs font-bold text-primary-foreground disabled:opacity-50"
          >
            Set up Trinity HQ
          </button>
          {bind.isError && (
            <p role="alert" className="text-xs text-destructive">
              {bind.error.message}
            </p>
          )}
        </div>
      )}
      {data?.binding === "bound" && (
        <>
          <nav aria-label="Business operations" className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {(
              [
                ["today", "Today"],
                ["sales", "Sales & products"],
                ["marketing", "Marketing"],
                ["clients", "My clients"],
                ["settings", "Control center"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={section === id}
                onClick={() => setSection(id)}
                className={`rounded-lg border px-3 py-3 text-xs font-semibold ${section === id ? "border-primary bg-primary text-primary-foreground" : "border-border hover:border-primary"}`}
              >
                {label}
              </button>
            ))}
          </nav>
          {section === "sales" && (
            <>
              <TrinityInboundPanel />
              <ChannelSalesPanel />
            </>
          )}
          {section === "clients" && (
            <>
              <HostedAgentFactoryPanel />
              <ClientEducationReviews />
            </>
          )}
          {section === "marketing" && (
            <>
              <ContentAutopilotPanel />
              <InstagramInsightsPanel />
              <TrinitySocialPanel />
            </>
          )}
          {section === "settings" && <OperationalHealthPanel />}
          {section === "today" && (
            <>
              <details className="rounded-xl border border-border p-4 space-y-3">
                <summary className="cursor-pointer font-semibold">
                  What is bringing in revenue?
                </summary>
                <p className="text-xs text-muted-foreground">
                  Recorded campaign labels, checkout starts, paid orders and explicitly linked
                  service sales. Lifetime records, not conversion-rate or causal return estimates.
                </p>
                {data.campaigns.map((row) => (
                  <div
                    key={JSON.stringify([row.source, row.campaign])}
                    className="rounded-lg border border-border p-3 text-xs"
                  >
                    <p className="font-semibold">
                      {row.source} · {row.campaign}
                    </p>
                    <p className="mt-1">
                      {row.inquiries} enquiries · {row.checkoutStarts} checkout starts ·{" "}
                      {row.paidOrders} paid digital orders
                    </p>
                    <p className="mt-1 text-primary">
                      Net digital sales: {formatUsdFromCents(row.sprintNetCents)} · linked service
                      sales: {formatUsdFromCents(row.serviceNetCents)}
                    </p>
                  </div>
                ))}
                {data.campaigns.length === 0 && (
                  <p className="text-xs">No recorded campaign evidence yet.</p>
                )}
              </details>
              <div className="rounded-xl border border-primary/40 bg-background p-4">
                <p className="eyebrow">— Next best action / recorded business data</p>
                <p className="mt-2 font-medium">{data.nextAction}</p>
                <div className="mt-3 flex flex-wrap gap-3 text-xs font-semibold text-primary">
                  <Link to="/console/pipeline">Sales & delivery →</Link>
                  <Link to="/console/queue">Approvals →</Link>
                  <Link to="/console/prospects">Find opportunities →</Link>
                </div>
              </div>
            </>
          )}
          {section === "settings" && (
            <div>
              <h3 className="font-semibold">Connect the essentials</h3>
              <p className="mt-1 text-xs text-muted-foreground">
                Credentials stay in server secrets. A configured tool is not necessarily live.
              </p>
              <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
                {data.connections.map((item) => (
                  <div key={item.provider} className="rounded-xl border border-border p-3 text-xs">
                    <p className="font-semibold">
                      {connectionNames[item.provider] ?? item.provider}
                    </p>
                    <p className="mt-1 text-muted-foreground">
                      {item.configured ? "Configured · test required" : "Setup required"}
                    </p>
                    {canProbe(item.provider) && item.configured && (
                      <button
                        type="button"
                        disabled={check.isPending}
                        onClick={() => {
                          if (canProbe(item.provider)) check.mutate(item.provider);
                        }}
                        className="mt-2 text-primary underline"
                      >
                        Test read access
                      </button>
                    )}
                    {check.data?.provider === item.provider && (
                      <p role="status" className="mt-2">
                        {check.data.detail}
                      </p>
                    )}
                  </div>
                ))}
              </div>
              {check.isError && (
                <p role="alert" className="mt-2 text-xs text-destructive">
                  {check.error.message}
                </p>
              )}
              <Link
                to="/console/models"
                className="mt-3 inline-block text-xs font-semibold text-primary"
              >
                Open guided connections and pricing settings →
              </Link>
            </div>
          )}
          {section === "sales" && (
            <>
              <div>
                <h3 className="font-semibold">Review our existing offers</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Only the saved catalogue determines current prices. Checkout and delivery must be
                  verified separately.
                </p>
                <div className="mt-3 max-h-72 space-y-2 overflow-y-auto">
                  {data.offers
                    .filter((offer) => offer.active)
                    .map((offer) => (
                      <div
                        key={offer.code}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3 text-xs"
                      >
                        <div>
                          <p className="font-medium">
                            {offer.name} · {formatUsdFromCents(offer.priceCents)}
                            {offer.billing === "monthly" ? "/mo" : ""}
                          </p>
                          <p className="mt-1 text-muted-foreground">
                            {offer.readiness.configurationComplete
                              ? "Configuration complete · live test required"
                              : offer.readiness.blockers.join(" · ")}
                          </p>
                        </div>
                        <Link to="/console/models" className="text-primary">
                          Configure
                        </Link>
                      </div>
                    ))}
                  {!data.offers.some((offer) => offer.active) && (
                    <p className="text-xs text-muted-foreground">
                      No active catalogue offers found.
                    </p>
                  )}
                </div>
              </div>
              <div>
                <h3 className="font-semibold">Launch a low-ticket pilot</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Proposed prices to validate, not live offers. Prepare one draft, check quality and
                  delivery economics, then configure and test checkout before launch.
                </p>
                <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {data.pilots.map((pilot, index) => (
                    <article
                      key={pilot.code}
                      className="space-y-2 rounded-xl border border-border bg-background p-4"
                    >
                      <p className="eyebrow">
                        {index < 3 ? "Recommended first tests" : "Next experiments"}
                      </p>
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="font-semibold">{pilot.name}</h4>
                        <span className="font-display text-xl text-primary">
                          {formatUsdFromCents(pilot.priceCents)}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground">{pilot.outcome}</p>
                      <p className="text-xs">Next offer: {pilot.upsell}</p>
                      {pilot.metrics && (
                        <p className="rounded-lg border border-border p-2 text-xs text-muted-foreground">
                          Recorded lifetime: {pilot.metrics.paymentCount} payment records ·{" "}
                          {formatUsdFromCents(pilot.metrics.netCollectedCents)} net collected ·{" "}
                          {pilot.metrics.deliveredProjects} delivered · {pilot.metrics.openProjects}{" "}
                          open
                        </p>
                      )}
                      <details className="text-xs text-muted-foreground">
                        <summary className="cursor-pointer">Validation plan</summary>
                        <p className="mt-2">{pilot.validation}</p>
                      </details>
                      <button
                        type="button"
                        disabled={stage.isPending || pilot.exists}
                        onClick={() => stage.mutate(pilot.code)}
                        className="rounded-full border border-primary px-3 py-1.5 text-xs text-primary disabled:opacity-50"
                      >
                        {pilot.exists
                          ? "In catalogue · review settings"
                          : "Prepare inactive offer draft"}
                      </button>
                    </article>
                  ))}
                </div>
                {stage.isError && (
                  <p role="alert" className="mt-2 text-xs text-destructive">
                    {stage.error.message}
                  </p>
                )}
                {stage.isSuccess && (
                  <p role="status" className="mt-2 text-xs text-primary">
                    Catalogue draft checked. Nothing published or charged.
                  </p>
                )}
              </div>
            </>
          )}
          <p className="text-xs text-muted-foreground">
            Instagram and YouTube content strategy can be prepared here. Direct publishing, ad
            spending and automated digital-product fulfillment require their own verified
            integrations and release tests.
          </p>
        </>
      )}
    </section>
  );
}
