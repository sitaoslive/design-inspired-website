import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import { buildQuickProductFn, readQuickCommerceOverviewFn } from "@/lib/quick-commerce.functions";
import { customerBriefSchema, recommendQuote, type CustomerBrief } from "@/domain/quick-commerce";

const usd = (cents: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);

export function QuickCommercePanel() {
  const [brief, setBrief] = useState<CustomerBrief>({
    business: "",
    niche: "",
    audience: "",
    goal: "",
    language: "en",
    accent: "#FF6A00",
    contactEmail: "",
  });
  const [kind, setKind] = useState<"website" | "marketing">("website");
  const [budget, setBudget] = useState("197");
  const query = useQuery({
    queryKey: ["quick-commerce"],
    queryFn: async () => readQuickCommerceOverviewFn({ headers: await getConsoleAuthHeaders() }),
    refetchInterval: 30000,
    retry: false,
  });
  const generation = useMutation({
    mutationFn: async () =>
      buildQuickProductFn({
        data: { kind, brief: customerBriefSchema.parse(brief) },
        headers: await getConsoleAuthHeaders(),
      }),
  });
  const data = query.data;
  return (
    <section className="rounded-2xl border border-primary/30 bg-card p-5 space-y-5">
      <header>
        <p className="eyebrow">— Revenue command center</p>
        <h2 className="text-2xl font-semibold">Your business, moving forward</h2>
        <p className="text-sm text-muted-foreground">
          Real collected revenue, production exceptions, sellable offers and instant personalized
          product previews.
        </p>
      </header>
      {query.isError && (
        <p className="text-sm text-destructive">
          Commercial overview unavailable; no figures fabricated.
        </p>
      )}
      {data && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl bg-background p-4">
              <p className="text-xs">Collected this month</p>
              <p className="text-2xl font-bold">{usd(data.collectedCents)}</p>
            </div>
            <div className="rounded-xl bg-background p-4">
              <p className="text-xs">Gap to operating target</p>
              <p className="text-2xl font-bold">
                {usd(Math.max(0, data.targetCents - data.collectedCents))}
              </p>
            </div>
            <div className="rounded-xl bg-background p-4">
              <p className="text-xs">Replied prospects to advance</p>
              <p className="text-2xl font-bold">{data.repliedProspects}</p>
            </div>
          </div>
          <div className="space-y-2">
            <h3 className="font-semibold">Agency exception queue</h3>
            {data.jobs
              .filter((j) => j.status === "failed" || j.status === "running")
              .map((j) => (
                <p className="text-xs rounded border p-2" key={j.id}>
                  {j.studio} · {j.status} ·{" "}
                  {j.error ?? "Check progress; do not replay uncertain submissions."}
                </p>
              ))}
            <a href="/console/pipeline" className="text-sm text-primary underline">
              Open sales and payment pipeline
            </a>
          </div>
          <div className="rounded-xl border border-border p-4 space-y-2">
            <h3 className="font-semibold">
              Tracked quick product sales · {usd(data.quickRevenueCents)}
            </h3>
            <p className="text-xs text-muted-foreground">
              Campaign-tagged purchases, not proof of causal lift. Refunds reduce totals.
            </p>
            {data.campaigns.map((c) => (
              <p className="text-xs" key={c.campaignId}>
                {c.campaignId} · {c.orders} paid orders · {usd(c.netCents)}
              </p>
            ))}
          </div>
          <div className="space-y-2">
            <h3 className="font-semibold">Low-ticket products</h3>
            <p className="text-xs text-muted-foreground">
              Proposed prices and cost assumptions require approval and matching Stripe prices.
              These are not live offers until configured.
            </p>
            <label className="text-xs">
              Customer budget in USD{" "}
              <input
                className="ml-2 bg-background border rounded p-1"
                type="number"
                min="0"
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
              />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              {data.products.map((p) => {
                const price = p.activeCents ?? p.proposedCents;
                const quote = recommendQuote({
                  priceCents: price,
                  costCents: p.costCeilingCents,
                  budgetCents: Math.round(Number(budget) * 100),
                  minimumMarginPct: 70,
                  maximumDiscountPct: 10,
                });
                return (
                  <article key={p.code} className="rounded-xl border p-3">
                    <p className="font-semibold">
                      {p.name} · {usd(price)}
                    </p>
                    <p className="text-xs">{p.scope}</p>
                    <p className="text-xs mt-2">
                      {p.checkoutConfigured
                        ? "Stripe price configured; verify before checkout"
                        : "Not connected to checkout"}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {quote.quoteCents === null
                        ? "Reduce scope or escalate"
                        : "Illustrative quote: " + usd(quote.quoteCents)}
                    </p>
                  </article>
                );
              })}
            </div>
          </div>
        </>
      )}
      <div className="rounded-xl border p-4 space-y-3">
        <h3 className="font-semibold">Personalized preview factory</h3>
        <p className="text-xs text-muted-foreground">
          Build a real responsive HTML page or ten-post marketing kit from a compact client brief.
          No invented portfolio, testimonials or revenue promises.
        </p>
        <select
          className="bg-background border rounded p-2"
          value={kind}
          onChange={(e) => {
            setKind(e.target.value === "marketing" ? "marketing" : "website");
            generation.reset();
          }}
        >
          <option value="website">Website Express</option>
          <option value="marketing">Marketing kit</option>
        </select>
        {(["business", "niche", "audience", "goal", "contactEmail"] as const).map((key) => (
          <label key={key} className="block text-xs capitalize">
            {key}
            <input
              className="block w-full rounded border bg-background p-2"
              value={brief[key]}
              onChange={(e) => {
                setBrief((b) => ({ ...b, [key]: e.target.value }));
                generation.reset();
              }}
            />
          </label>
        ))}
        <label className="text-xs">
          Brand accent{" "}
          <input
            type="color"
            value={brief.accent}
            onChange={(e) => setBrief((b) => ({ ...b, accent: e.target.value }))}
          />
        </label>
        <label className="ml-3 text-xs">
          Language{" "}
          <select
            value={brief.language}
            onChange={(e) =>
              setBrief((b) => ({ ...b, language: e.target.value === "es" ? "es" : "en" }))
            }
          >
            <option value="en">English</option>
            <option value="es">Spanish</option>
          </select>
        </label>
        <button
          type="button"
          disabled={generation.isPending || !customerBriefSchema.safeParse(brief).success}
          className="block rounded-full bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50"
          onClick={() => generation.mutate()}
        >
          Generate personalized product
        </button>
        {generation.isError && (
          <p role="alert" className="text-sm text-destructive">
            {generation.error.message}
          </p>
        )}
        {generation.data && (
          <div className="space-y-2">
            <p className="text-xs">
              {generation.data.cacheHit
                ? "Reused validated output"
                : "Generated with " + generation.data.model}
            </p>
            {generation.data.mime === "text/html" ? (
              <iframe
                title="Responsive website preview"
                sandbox=""
                srcDoc={generation.data.output}
                className="w-full h-[480px] rounded-xl border"
              />
            ) : (
              <pre className="max-h-80 overflow-auto whitespace-pre-wrap text-xs">
                {generation.data.output}
              </pre>
            )}
            <button
              type="button"
              className="rounded border px-3 py-2 text-xs"
              onClick={() => {
                const result = generation.data;
                if (!result) return;
                const url = URL.createObjectURL(new Blob([result.output], { type: result.mime }));
                const link = document.createElement("a");
                link.href = url;
                link.download = result.mime === "text/html" ? "website.html" : "marketing-kit.json";
                link.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
              }}
            >
              Export actual product
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
