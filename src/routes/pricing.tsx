import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { ArrowRight, Check } from "lucide-react";
import { CtaLink, PageHero } from "@/components/site/ui";
import { FaqList } from "@/components/site/FaqList";
import { faqs } from "@/lib/site-content";
import { formatPrice, plansQuery } from "@/lib/plans";

const desc =
  "Trinity AI plans provide access to the business workspace and its coordinated AI capabilities. Provider usage and integration access depend on the enabled plan and verified connections.";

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
      { title: "Pricing — Trinity AI" },
      { name: "description", content: desc },
      { property: "og:title", content: "Pricing — Trinity AI" },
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
        eyebrow="Pricing"
        title="Choose your access"
        accent="to Trinity."
        text="Choose the access level that fits your business. MUSE is your single interface; specialist capabilities work behind the scenes. Review each plan’s current limits and included usage before subscribing."
      />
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
