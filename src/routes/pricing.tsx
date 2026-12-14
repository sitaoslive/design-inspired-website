import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { ArrowRight, Check } from "lucide-react";
import { CtaLink, PageHero } from "@/components/site/ui";
import { FaqList } from "@/components/site/FaqList";
import { faqs } from "@/lib/site-content";
import { formatPrice, plansQuery } from "@/lib/plans";

const desc =
  "Transparent subscriptions for Trinity's AI creative production studios. Business AI agent subscriptions are scoped separately around usage, channels and integrations.";

export const Route = createFileRoute("/pricing")({
  loader: ({ context }) => context.queryClient.ensureQueryData(plansQuery),
  component: Pricing,
  errorComponent: () => (
    <p className="px-5 pt-40 text-center text-muted-foreground">
      Plans could not load. Please refresh.
    </p>
  ),
  notFoundComponent: () => <p className="px-5 pt-40 text-center">Not found</p>,
  head: () => ({
    meta: [
      { title: "Creative production pricing — Trinity" },
      { name: "description", content: desc },
      { property: "og:title", content: "Creative production pricing — Trinity" },
      { property: "og:description", content: desc },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { property: "og:url", content: "/pricing" },
    ],
    links: [{ rel: "canonical", href: "/pricing" }],
  }),
});

function Pricing() {
  const { data: plans } = useSuspenseQuery(plansQuery);
  return (
    <>
      <PageHero
        eyebrow="AI creative production subscriptions"
        title="Pick your level"
        accent="of wow."
        text="These plans power the creative production platform: monthly credits, brand context and access to specialist AI studios. Business AI agents are offered separately through Trinity AI."
      />
      <section className="mx-auto max-w-7xl px-5 pt-4">
        <div className="flex flex-col gap-5 rounded-2xl border border-primary/30 bg-card p-7 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="eyebrow">Looking for business AI agents?</p>
            <h2 className="mt-2 font-display text-2xl md:text-3xl">
              Agent subscriptions are a different product.
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
              Explore sales, booking and customer experience agents, or request a custom system
              designed around your workflows.
            </p>
          </div>
          <Link
            to="/ai"
            className="inline-flex shrink-0 items-center gap-2 text-xs font-bold uppercase tracking-widest text-primary"
          >
            Explore Trinity AI <ArrowRight className="size-4" />
          </Link>
        </div>
      </section>
      <section className="mx-auto grid max-w-7xl gap-4 px-5 py-20 md:grid-cols-3">
        {plans.map((p) => (
          <article
            key={p.slug}
            className={`flex flex-col rounded-2xl border bg-card p-8 ${p.featured ? "border-primary shadow-glow" : "border-border"}`}
          >
            <p className="eyebrow">{p.featured ? "Most popular" : "Plan"}</p>
            <h2 className="mt-4 font-display text-5xl">{p.name}</h2>
            <p className="mt-6 flex items-baseline gap-2">
              <span className="font-display text-6xl text-primary">
                {formatPrice(p.monthly_price_cents)}
              </span>
              <span className="text-sm text-muted-foreground">/ month</span>
            </p>
            <p className="mt-3 text-sm text-muted-foreground">{p.tagline}</p>
            <ul className="mt-8 flex-1 space-y-3">
              {p.features.map((f) => (
                <li key={f} className="flex gap-3 text-sm">
                  <Check className="size-4 shrink-0 text-primary" />
                  {f}
                </li>
              ))}
            </ul>
            <Link
              to="/auth"
              search={{ plan: p.slug }}
              className={`group mt-8 inline-flex items-center justify-center gap-2 rounded-full px-7 py-3.5 text-xs font-bold uppercase tracking-[0.2em] transition ${p.featured ? "bg-primary text-primary-foreground hover:bg-primary-glow" : "border border-border hover:border-primary hover:text-primary"}`}
            >
              Choose {p.name}{" "}
              <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
            </Link>
          </article>
        ))}
      </section>
      <section className="mx-auto max-w-7xl px-5 pb-16">
        <div className="grid gap-6 rounded-2xl border border-border bg-card p-8 md:grid-cols-[1fr_auto] md:items-center">
          <div>
            <p className="eyebrow">Enterprise</p>
            <p className="mt-2 font-display text-3xl">Agencies & global organisations</p>
            <p className="mt-2 text-sm text-muted-foreground">
              Dedicated strategist, custom models, SLA and security review. Custom pricing.
            </p>
          </div>
          <CtaLink to="/contact" variant="ghost">
            Talk to us
          </CtaLink>
        </div>
      </section>
      <section className="mx-auto max-w-3xl px-5 pb-28">
        <FaqList items={faqs.slice(4)} />
      </section>
    </>
  );
}
