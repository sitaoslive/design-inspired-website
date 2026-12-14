import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Play } from "lucide-react";
import header from "@/assets/header.jpg.asset.json";
import { Reveal } from "@/components/site/Reveal";
import { studioImages } from "@/components/site/studio-images";
import product from "@/assets/product.jpg.asset.json";
import perfume from "@/assets/perfume.jpg.asset.json";
import car from "@/assets/car.jpg.asset.json";
import web from "@/assets/web.jpg.asset.json";
import founder from "@/assets/founder.jpg.asset.json";
import { CtaLink, SectionHead } from "@/components/site/ui";
import { industries, steps, studios, faqs } from "@/lib/site-content";
import { formatPrice, plansQuery } from "@/lib/plans";
import { FaqList } from "@/components/site/FaqList";
import { FinalCta } from "@/components/site/FinalCta";

export const Route = createFileRoute("/")({
  component: Index,
  head: () => ({
    meta: [
      { title: "Trinity AI — Your Business, Powered by AI" },
      {
        name: "description",
        content:
          "One intelligent assistant coordinates growth, sales, marketing, customer relationships and operations for your business.",
      },
      { property: "og:title", content: "Trinity AI — Your Imagination. Our Intelligence." },
      {
        property: "og:description",
        content: "One AI assistant. A coordinated business workforce. By Trinity AD.",
      },
      { property: "og:url", content: "/" },
    ],
    links: [{ rel: "canonical", href: "/" }],
  }),
});

const marquee = [
  "Growth",
  "Sales",
  "Marketing",
  "Customers",
  "Operations",
  "Finance",
  "Strategy",
  "Execution",
];

const fallbackHomePlans = [
  {
    slug: "spark",
    name: "Spark",
    monthly_price_cents: 4900,
    tagline: "Founders and small teams who need one organised business assistant",
    featured: false,
  },
  {
    slug: "director",
    name: "Director",
    monthly_price_cents: 9900,
    tagline: "Growing businesses coordinating more work",
    featured: true,
  },
  {
    slug: "studio",
    name: "Studio",
    monthly_price_cents: 19900,
    tagline: "Teams managing multiple business functions",
    featured: false,
  },
];

function Index() {
  const { data: loadedPlans } = useQuery(plansQuery);
  const homePlans = loadedPlans && loadedPlans.length > 0 ? loadedPlans : fallbackHomePlans;

  return (
    <>
      {/* Hero */}
      <section className="relative flex min-h-[100svh] items-end overflow-hidden pb-20 pt-32">
        <div className="absolute inset-0 overflow-hidden">
          <img
            src={header.url}
            alt="Cinematic night film set lit in orange"
            className="size-full object-cover opacity-80 animate-kenburns"
            fetchPriority="high"
          />
        </div>
        <div className="absolute inset-0 bg-linear-to-t from-background via-background/50 to-background/30" />
        <div className="absolute inset-0 vignette" />
        <div className="absolute inset-0 light-sweep" />
        <div className="absolute inset-0 film-grain" />
        <div className="absolute inset-x-0 top-0 h-[6vh] bg-background" aria-hidden />
        <div className="absolute inset-x-0 bottom-0 h-[6vh] bg-background" aria-hidden />
        <div className="absolute right-5 top-24 hidden items-center gap-2 font-mono text-xs uppercase tracking-widest text-muted-foreground md:flex">
          <span className="size-2 rounded-full bg-primary animate-blink" /> REC · 00:00:24:12
        </div>
        <div className="relative mx-auto w-full max-w-7xl px-5">
          <p className="eyebrow animate-rise">— AI business operating system by Trinity AD</p>
          <h1 className="mt-5 max-w-full break-words font-display text-[clamp(2.15rem,8.4vw,8.5rem)] leading-[0.9]">
            <span className="block animate-rise" style={{ animationDelay: "120ms" }}>
              Your business.
            </span>
            <span className="block animate-rise" style={{ animationDelay: "260ms" }}>
              One <span className="text-primary">intelligence.</span>
            </span>
            <span className="block animate-rise" style={{ animationDelay: "400ms" }}>
              More momentum.
            </span>
          </h1>
          <div
            className="mt-10 grid gap-8 animate-rise md:grid-cols-[1fr_auto] md:items-end"
            style={{ animationDelay: "560ms" }}
          >
            <p className="max-w-xl text-lg text-muted-foreground">
              Tell MUSE what you want to achieve. Trinity coordinates the right business
              capabilities, organises the work and brings important decisions back to you.
            </p>
            <div className="flex flex-wrap gap-3">
              <CtaLink to="/auth">Meet Trinity</CtaLink>
              <CtaLink to="/studios" variant="ghost">
                See capabilities
              </CtaLink>
            </div>
          </div>
        </div>
      </section>

      {/* Marquee */}
      <div className="overflow-hidden border-y border-border py-6 text-muted-foreground">
        <div className="flex w-max animate-marquee gap-12">
          {[...marquee, ...marquee].map((m, i) => (
            <span key={i} className="font-display text-2xl">
              {m} <span className="text-primary">✦</span>
            </span>
          ))}
        </div>
      </div>

      {/* Intro */}
      <section className="mx-auto max-w-7xl px-5 py-28">
        <div className="grid gap-12 md:grid-cols-2 md:items-center">
          <SectionHead
            eyebrow="The operating system"
            title="Your entire business."
            accent="One intelligence."
            text="One conversational interface coordinates specialist AI capabilities across growth, sales, marketing, customer success and operations. Creative production becomes one capability inside a much bigger business system."
          />
          <div className="grid grid-cols-2 gap-4">
            <figure className="overflow-hidden rounded-2xl border border-border">
              <img
                src={product.url}
                alt="Coffee bag product shot with orange light"
                loading="lazy"
                className="grayscale transition duration-700 hover:grayscale-0 aspect-[4/5] w-full object-cover"
              />
              <figcaption className="p-3 text-xs uppercase tracking-widest text-muted-foreground">
                Product · Rebrand
              </figcaption>
            </figure>
            <figure className="mt-12 overflow-hidden rounded-2xl border border-border">
              <img
                src={car.url}
                alt="Black sports car with orange light streaks"
                loading="lazy"
                className="grayscale transition duration-700 hover:grayscale-0 aspect-[4/5] w-full object-cover"
              />
              <figcaption className="p-3 text-xs uppercase tracking-widest text-muted-foreground">
                Automotive · Film
              </figcaption>
            </figure>
          </div>
        </div>
      </section>

      {/* Studios */}
      <section className="border-t border-border bg-secondary py-28">
        <div className="mx-auto max-w-7xl px-5">
          <SectionHead
            eyebrow="Specialist capabilities"
            title="One intelligence."
            accent="Many capabilities."
          />
          <div className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {studios.map((s, i) => (
              <Reveal key={s.name} delay={(i % 4) * 80}>
                <Link
                  to="/auth"
                  className="group relative block aspect-[3/4] overflow-hidden rounded-2xl border border-border"
                >
                  <img
                    src={studioImages[s.name] ?? header.url}
                    alt={`${s.name} visual`}
                    loading="lazy"
                    className="absolute inset-0 size-full object-cover grayscale transition duration-700 group-hover:scale-105 group-hover:grayscale-0"
                  />
                  <div className="absolute inset-0 bg-linear-to-t from-background via-background/60 to-transparent" />
                  <div className="absolute inset-0 flex flex-col justify-between p-6">
                    <div className="flex items-center justify-between">
                      <span className="eyebrow">{s.tag}</span>
                      <span className="font-mono text-xs text-muted-foreground">0{i + 1}</span>
                    </div>
                    <div>
                      <h3 className="font-display text-3xl transition-colors group-hover:text-primary">
                        {s.name}
                      </h3>
                      <p className="mt-2 max-h-0 overflow-hidden text-sm text-muted-foreground opacity-0 transition-all duration-500 group-hover:max-h-32 group-hover:opacity-100 group-focus-visible:max-h-32 group-focus-visible:opacity-100">
                        {s.text}
                      </p>
                    </div>
                  </div>
                </Link>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* Cinema showcase */}
      <section className="mx-auto max-w-7xl px-5 py-28">
        <SectionHead
          eyebrow="Creative production capability"
          title="When your business"
          accent="needs a story."
          text="MUSE can coordinate campaign concepts, images, video and websites when creative production is part of the business objective. Customers do not need to manage separate studios."
        />
        <div className="relative mt-12 overflow-hidden rounded-2xl border border-border bg-black">
          <div className="absolute inset-x-0 top-0 z-10 h-[8%] bg-background" aria-hidden />
          <div className="absolute inset-x-0 bottom-0 z-10 h-[8%] bg-background" aria-hidden />
          <img
            src={perfume.url}
            alt="Botanical perfume bottles among dark leaves"
            loading="lazy"
            className="aspect-[2.39/1] w-full object-cover transition duration-[2s] hover:scale-105"
          />
          <div className="absolute inset-0 vignette" />
          <div className="absolute left-6 top-[11%] z-20 font-mono text-[10px] uppercase tracking-widest text-muted-foreground md:left-10">
            SC 04 · TK 2 · 2.39:1
          </div>
          <div className="absolute inset-0 bg-linear-to-t from-background/90 to-transparent" />
          <div className="absolute bottom-[8%] left-0 right-0 z-20 flex items-end justify-between gap-4 p-6 md:p-10">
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
          <img
            src={web.url}
            alt="Bright architectural interior used as a website hero"
            loading="lazy"
            className="grayscale transition duration-700 hover:grayscale-0 aspect-[4/3] w-full rounded-2xl border border-border object-cover"
          />
          <div>
            <SectionHead
              eyebrow="Website Studio"
              title="Make your website"
              accent="interactive."
              text="Websites that move like your films: immersive storytelling, built to convert, designed around your Trinity DNA."
            />
            <div className="mt-8">
              <CtaLink to="/studios" variant="ghost">
                See all studios
              </CtaLink>
            </div>
          </div>
        </div>
      </section>

      {/* Industries */}
      <section className="mx-auto max-w-7xl px-5 py-28">
        <SectionHead eyebrow="Industry solutions" title="Built for" accent="your world." />
        <div className="mt-12 grid gap-4 md:grid-cols-3">
          {industries.map((ind) => (
            <div
              key={ind.name}
              className="rounded-2xl border border-border bg-card p-7 transition hover:border-primary"
            >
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
            <img
              src={founder.url}
              alt="Creative director portrait in black and white"
              loading="lazy"
              className="aspect-[4/5] w-full object-cover grayscale"
            />
            <div className="absolute bottom-0 left-0 right-0 bg-linear-to-t from-background p-8">
              <p className="eyebrow">Trinity DNA</p>
              <p className="mt-2 font-display text-4xl">Every brand has a code.</p>
              <p className="mt-3 text-sm text-muted-foreground">
                Your audience, tone, colours and references, learned once and applied to everything
                you create.
              </p>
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
          {homePlans.map((p) => (
            <Link
              key={p.slug}
              to="/auth"
              search={{ plan: p.slug }}
              className={`group flex flex-col justify-between rounded-sm border p-7 transition hover:-translate-y-1 ${p.featured ? "border-primary bg-card shadow-glow" : "border-border bg-card hover:border-primary"}`}
            >
              <div>
                <p className="eyebrow">{p.featured ? "Most popular" : "Plan"}</p>
                <h3 className="mt-4 font-display text-4xl">{p.name}</h3>
                <p className="mt-2 font-display text-2xl text-primary">
                  {formatPrice(p.monthly_price_cents)}
                  <span className="ml-1 font-sans text-xs text-muted-foreground">/ mo</span>
                </p>
                <p className="mt-3 text-sm text-muted-foreground">{p.tagline}</p>
              </div>
              <span className="mt-6 inline-flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-primary">
                Choose {p.name}{" "}
                <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1" />
              </span>
            </Link>
          ))}
          <Link
            to="/contact"
            className="group flex flex-col justify-between rounded-sm border border-border bg-card p-7 transition hover:-translate-y-1 hover:border-primary"
          >
            <div>
              <p className="eyebrow">Enterprise</p>
              <h3 className="mt-4 font-display text-4xl">Enterprise</h3>
              <p className="mt-2 font-display text-2xl text-primary">Custom</p>
              <p className="mt-3 text-sm text-muted-foreground">
                Agencies & global organisations with dedicated strategist and SLA.
              </p>
            </div>
            <span className="mt-6 inline-flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-primary">
              Talk to us{" "}
              <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1" />
            </span>
          </Link>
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
