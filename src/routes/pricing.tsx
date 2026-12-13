import { createFileRoute } from "@tanstack/react-router";
import { Check } from "lucide-react";
import { CtaLink, PageHero } from "@/components/site/ui";
import { FaqList } from "@/components/site/FaqList";
import { faqs, plans } from "@/lib/site-content";

export const Route = createFileRoute("/pricing")({
  component: Pricing,
  head: () => ({ meta: [{ title: "Pricing — Trinity AI" }, { name: "description", content: "Starter, Pro, Business and Enterprise plans for AI creative production, billed monthly or annually." }, { property: "og:title", content: "Pricing — Trinity AI" }, { property: "og:description", content: "Starter, Pro, Business and Enterprise plans for AI creative production, billed monthly or annually." }, { property: "og:url", content: "/pricing" }], links: [{ rel: "canonical", href: "/pricing" }] }),
});

function Pricing() {
  return (
    <>
      <PageHero eyebrow="Pricing" title="Pick your level" accent="of wow." text="Every plan includes monthly creative credits and your Trinity DNA. Billed monthly or annually, with extra credit packages whenever you need them." />
      <section className="mx-auto grid max-w-7xl gap-4 px-5 py-20 md:grid-cols-2 lg:grid-cols-4">
        {plans.map((p) => {
          const featured = "featured" in p;
          return (
            <article key={p.name} className={`flex flex-col rounded-2xl border bg-card p-8 ${featured ? "border-primary shadow-glow" : "border-border"}`}>
              <p className="eyebrow">{featured ? "Most popular" : "Plan"}</p>
              <h2 className="mt-4 font-display text-5xl">{p.name}</h2>
              <p className="mt-3 text-sm text-muted-foreground">{p.for}</p>
              <ul className="mt-8 flex-1 space-y-3">
                {p.features.map((f) => (
                  <li key={f} className="flex gap-3 text-sm"><Check className="size-4 shrink-0 text-primary" />{f}</li>
                ))}
              </ul>
              <div className="mt-8"><CtaLink to="/contact" variant={featured ? "primary" : "ghost"}>Get pricing</CtaLink></div>
            </article>
          );
        })}
      </section>
      <section className="mx-auto max-w-3xl px-5 pb-28">
        <FaqList items={faqs.slice(4)} />
      </section>
    </>
  );
}
