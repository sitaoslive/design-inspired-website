import { createFileRoute, Link } from "@tanstack/react-router";
import { Play } from "lucide-react";
import hero from "@/assets/hero.jpg.asset.json";
import product from "@/assets/product.jpg.asset.json";
import perfume from "@/assets/perfume.jpg.asset.json";
import car from "@/assets/car.jpg.asset.json";
import web from "@/assets/web.jpg.asset.json";
import founder from "@/assets/founder.jpg.asset.json";
import { CtaLink, SectionHead } from "@/components/site/ui";
import { industries, plans, steps, studios, faqs } from "@/lib/site-content";
import { FaqList } from "@/components/site/FaqList";
import { FinalCta } from "@/components/site/FinalCta";

export const Route = createFileRoute("/")({
  component: Index,
  head: () => ({
    meta: [
      { title: "Trinity AI — Your Imagination. Our Intelligence." },
      { name: "description", content: "Create breathtaking advertisements, cinematic videos, extraordinary websites and complete marketing campaigns from one intelligent platform." },
      { property: "og:title", content: "Trinity AI — Your Imagination. Our Intelligence." },
      { property: "og:description", content: "The AI creative production platform from Trinity AD." },
      { property: "og:url", content: "/" },
    ],
    links: [{ rel: "canonical", href: "/" }],
  }),
});

const marquee = ["Cinema", "Images", "Websites", "Campaigns", "Social", "Sound", "3D", "Brand DNA"];

function Index() {
  return (
    <>
      {/* Hero */}
      <section className="relative flex min-h-[100svh] items-end overflow-hidden pb-16 pt-32">
        <img src={hero.url} alt="Director behind a cinema camera on a night film set" className="absolute inset-0 size-full object-cover opacity-70 grayscale contrast-125" fetchPriority="high" />
        <div className="absolute inset-0 bg-linear-to-t from-background via-background/40 to-background/20" />
        <div className="absolute inset-0 film-grain" />
        <div className="relative mx-auto w-full max-w-7xl px-5">
          <p className="eyebrow">— AI creative production by Trinity AD</p>
          <h1 className="mt-5 font-display text-[clamp(3rem,9vw,8.5rem)]">
            Your imagination.<br />Our <span className="text-primary">intelligence.</span><br />Limitless possibilities.
          </h1>
          <div className="mt-8 grid gap-8 md:grid-cols-[1fr_auto] md:items-end">
            <p className="max-w-xl text-lg text-muted-foreground">
              Meet the next generation of AI-powered creative production. Create breathtaking advertisements, cinematic videos, extraordinary websites and complete marketing campaigns from one intelligent platform.
            </p>
            <div className="flex flex-wrap gap-3">
              <CtaLink to="/start">Start creating</CtaLink>
              <CtaLink to="/studios" variant="ghost">Explore Trinity</CtaLink>
            </div>
          </div>
        </div>
      </section>

      {/* Marquee */}
      <div className="overflow-hidden border-y border-border py-6 text-muted-foreground">
        <div className="flex w-max animate-marquee gap-12">
          {[...marquee, ...marquee].map((m, i) => (
            <span key={i} className="font-display text-2xl">{m} <span className="text-primary">✦</span></span>
          ))}
        </div>
      </div>

      {/* Intro */}
      <section className="mx-auto max-w-7xl px-5 py-28">
        <div className="grid gap-12 md:grid-cols-2 md:items-center">
          <SectionHead eyebrow="The platform" title="Ordinary products." accent="Impossible to ignore." text="One platform that thinks like a world-class agency and produces like a full studio. Strategy, cinema, imagery, web and campaigns, all from a single brief." />
          <div className="grid grid-cols-2 gap-4">
            <figure className="overflow-hidden rounded-2xl border border-border">
              <img src={product.url} alt="Coffee bag product shot with orange light" loading="lazy" className="grayscale transition duration-700 hover:grayscale-0 aspect-[4/5] w-full object-cover" />
              <figcaption className="p-3 text-xs uppercase tracking-widest text-muted-foreground">Product · Rebrand</figcaption>
            </figure>
            <figure className="mt-12 overflow-hidden rounded-2xl border border-border">
              <img src={car.url} alt="Black sports car with orange light streaks" loading="lazy" className="grayscale transition duration-700 hover:grayscale-0 aspect-[4/5] w-full object-cover" />
              <figcaption className="p-3 text-xs uppercase tracking-widest text-muted-foreground">Automotive · Film</figcaption>
            </figure>
          </div>
        </div>
      </section>

      {/* Studios */}
      <section className="border-t border-border bg-secondary py-28">
        <div className="mx-auto max-w-7xl px-5">
          <SectionHead eyebrow="AI creative studios" title="Eight studios." accent="One intelligence." />
          <div className="mt-14 grid gap-px overflow-hidden rounded-2xl border border-border bg-border sm:grid-cols-2 lg:grid-cols-4">
            {studios.map((s, i) => (
              <article key={s.name} className="group bg-card p-7 transition-colors hover:bg-accent">
                <div className="flex items-center justify-between">
                  <span className="eyebrow">{s.tag}</span>
                  <span className="text-xs text-muted-foreground">0{i + 1}</span>
                </div>
                <h3 className="mt-10 font-display text-3xl transition-colors group-hover:text-primary">{s.name}</h3>
                <p className="mt-3 text-sm text-muted-foreground">{s.text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Cinema showcase */}
      <section className="mx-auto max-w-7xl px-5 py-28">
        <SectionHead eyebrow="Cinema Studio" title="Tell the" accent="whole story." text="From script to final cut: commercials, product films and brand stories planned shot by shot." />
        <div className="relative mt-12 overflow-hidden rounded-2xl border border-border">
          <img src={perfume.url} alt="Botanical perfume bottles among dark leaves" loading="lazy" className="grayscale transition duration-700 hover:grayscale-0 aspect-[16/9] w-full object-cover" />
          <div className="absolute inset-0 bg-linear-to-t from-background/90 to-transparent" />
          <div className="absolute bottom-0 left-0 right-0 flex items-end justify-between gap-4 p-6 md:p-10">
            <div className="min-w-0">
              <p className="eyebrow">Showcase</p>
              <p className="mt-2 font-display text-4xl md:text-6xl">Botanical refills</p>
            </div>
            <span className="grid size-16 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground shadow-glow">
              <Play className="size-6 fill-current" />
            </span>
          </div>
        </div>
      </section>

      {/* Website showcase */}
      <section className="border-y border-border bg-secondary py-28">
        <div className="mx-auto grid max-w-7xl gap-12 px-5 md:grid-cols-2 md:items-center">
          <img src={web.url} alt="Bright architectural interior used as a website hero" loading="lazy" className="grayscale transition duration-700 hover:grayscale-0 aspect-[4/3] w-full rounded-2xl border border-border object-cover" />
          <div>
            <SectionHead eyebrow="Website Studio" title="Make your website" accent="interactive." text="Websites that move like your films: immersive storytelling, built to convert, designed around your Trinity DNA." />
            <div className="mt-8"><CtaLink to="/studios" variant="ghost">See all studios</CtaLink></div>
          </div>
        </div>
      </section>

      {/* Industries */}
      <section className="mx-auto max-w-7xl px-5 py-28">
        <SectionHead eyebrow="Industry solutions" title="Built for" accent="your world." />
        <div className="mt-12 grid gap-4 md:grid-cols-3">
          {industries.map((ind) => (
            <div key={ind.name} className="rounded-2xl border border-border bg-card p-7 transition hover:border-primary">
              <h3 className="font-display text-2xl">{ind.name}</h3>
              <p className="mt-3 text-sm text-muted-foreground">{ind.text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* DNA + How it works */}
      <section className="border-t border-border bg-secondary py-28">
        <div className="mx-auto grid max-w-7xl gap-16 px-5 md:grid-cols-2">
          <div className="relative overflow-hidden rounded-2xl border border-border">
            <img src={founder.url} alt="Creative director portrait in black and white" loading="lazy" className="aspect-[4/5] w-full object-cover grayscale" />
            <div className="absolute bottom-0 left-0 right-0 bg-linear-to-t from-background p-8">
              <p className="eyebrow">Trinity DNA</p>
              <p className="mt-2 font-display text-4xl">Every brand has a code.</p>
              <p className="mt-3 text-sm text-muted-foreground">Your audience, tone, colours and references, learned once and applied to everything you create.</p>
            </div>
          </div>
          <div>
            <SectionHead eyebrow="How it works" title="Three steps." accent="Zero ordinary." />
            <ol className="mt-12 space-y-10">
              {steps.map((s) => (
                <li key={s.n} className="grid grid-cols-[auto_1fr] gap-6">
                  <span className="font-display text-6xl text-primary">{s.n}</span>
                  <div>
                    <h3 className="font-display text-3xl">{s.title}</h3>
                    <p className="mt-2 text-muted-foreground">{s.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      {/* Plans */}
      <section className="mx-auto max-w-7xl px-5 py-28">
        <SectionHead eyebrow="Subscription plans" title="Pick your level" accent="of wow." />
        <div className="mt-12 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {plans.map((p) => (
            <Link key={p.name} to="/pricing" className={`rounded-sm border p-7 transition hover:-translate-y-1 ${"featured" in p ? "border-primary bg-card shadow-glow" : "border-border bg-card"}`}>
              <p className="eyebrow">{"featured" in p ? "Most popular" : "Plan"}</p>
              <h3 className="mt-4 font-display text-4xl">{p.name}</h3>
              <p className="mt-3 text-sm text-muted-foreground">{p.for}</p>
            </Link>
          ))}
        </div>
      </section>

      {/* FAQ */}
      <section className="border-t border-border bg-secondary py-28">
        <div className="mx-auto grid max-w-7xl gap-12 px-5 md:grid-cols-[1fr_1.4fr]">
          <SectionHead eyebrow="FAQ" title="Questions," accent="answered." />
          <FaqList items={faqs.slice(0, 4)} />
        </div>
      </section>

      <FinalCta />
    </>
  );
}
