import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, ArrowUpRight, MoveUpRight, Sparkles } from "lucide-react";
import product from "@/assets/product.jpg.asset.json";
import perfume from "@/assets/perfume.jpg.asset.json";
import car from "@/assets/car.jpg.asset.json";
import web from "@/assets/web.jpg.asset.json";
import founder from "@/assets/founder.jpg.asset.json";
import { LegacyAdExperiences, legacyAdMediaReady } from "@/components/LegacyAdExperiences";

export const Route = createFileRoute("/ad")({
  component: TrinityAd,
  head: () => ({
    meta: [
      { title: "Trinity Ad — Ordinary products. Impossible to ignore." },
      {
        name: "description",
        content:
          "A creative intelligence studio for brand strategy, product reinvention, cinematic advertising, websites and campaigns. Human thinking, advanced AI production.",
      },
      { property: "og:title", content: "Trinity Ad — Tell the story differently" },
      {
        property: "og:description",
        content:
          "Strategy, reinvention and creative experiences that make brands impossible to ignore.",
      },
      { property: "og:url", content: "/ad" },
    ],
    links: [{ rel: "canonical", href: "/ad" }],
  }),
});

const services = [
  [
    "01",
    "Brand reinvention",
    "Positioning, identity, packaging and a distinctive visual world that gives people a reason to remember you.",
  ],
  [
    "02",
    "Cinematic advertising",
    "High-impact product films, social campaigns and commercials built around one unforgettable idea.",
  ],
  [
    "03",
    "Digital experiences",
    "Conversion-minded websites and e-commerce experiences that feel as considered as the brand itself.",
  ],
  [
    "04",
    "Content engine",
    "A consistent stream of on-brand campaigns, reels, product visuals and creative assets.",
  ],
  [
    "05",
    "Creative direction",
    "The human thinking that turns AI tools into a coherent, commercially useful creative system.",
  ],
  [
    "06",
    "AI brand intelligence",
    "Brand DNA and strategic knowledge translated into agents that communicate in your brand's language.",
  ],
];

const offers = [
  [
    "Free WOW Preview",
    "A first look at what your product could become.",
    "FREE",
    "Start with a preview",
  ],
  [
    "WOW Reel",
    "A cinematic product film designed to stop the scroll.",
    "From $497",
    "Create a WOW Reel",
  ],
  [
    "Campaign Pack",
    "A connected campaign concept and creative asset set.",
    "From $1,490",
    "Build a campaign",
  ],
  [
    "Content Engine",
    "Ongoing creative production for brands that need consistency.",
    "From $1,190 / month",
    "Build my content engine",
  ],
];

function TrinityAd() {
  return (
    <>
      <section className="relative isolate flex min-h-[92svh] items-end overflow-hidden bg-background pb-16 pt-32 md:pb-24">
        {legacyAdMediaReady ? (
          <picture>
            <source media="(max-width: 767px)" srcSet="/trinity-ad/hero-portrait.webp" />
            <img
              src="/trinity-ad/trinity-hero.webp"
              alt="Original Trinity Ad founder and black dog campaign"
              className="absolute inset-0 size-full object-cover object-center opacity-55"
              fetchPriority="high"
            />
          </picture>
        ) : (
          <img
            src={product.url}
            alt="Premium product campaign photography"
            className="absolute inset-0 size-full object-cover object-center opacity-55"
            fetchPriority="high"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-r from-background via-background/80 to-background/20" />
        <div className="absolute inset-0 bg-gradient-to-t from-background via-transparent to-background/15" />
        <div className="absolute inset-0 film-grain" />
        <div className="relative mx-auto w-full max-w-7xl px-5">
          <p className="eyebrow">TRINITY AD / CREATIVE INTELLIGENCE STUDIO</p>
          <h1 className="mt-7 max-w-6xl font-display text-[clamp(3.8rem,10vw,10rem)] leading-[.82]">
            Ordinary products.
            <span className="block text-primary">Impossible to ignore.</span>
          </h1>
          <div className="mt-10 grid gap-8 md:grid-cols-[1fr_auto] md:items-end">
            <p className="max-w-2xl text-lg leading-8 text-muted-foreground">
              We find the story, shape the strategy and create the experience that makes your brand
              matter. Human creative direction, amplified by advanced AI production.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link
                to="/contact"
                className="inline-flex items-center gap-3 rounded-full bg-primary px-7 py-4 text-xs font-bold uppercase tracking-[.16em] text-primary-foreground transition hover:brightness-110"
              >
                Start a project <ArrowUpRight className="size-4" />
              </Link>
              <a
                href="#selected-work"
                className="inline-flex items-center gap-3 rounded-full border border-white/25 px-7 py-4 text-xs font-bold uppercase tracking-[.16em] transition hover:border-primary hover:text-primary"
              >
                Explore the work <ArrowRight className="size-4" />
              </a>
            </div>
          </div>
          <div className="mt-16 flex flex-wrap gap-x-8 gap-y-3 border-t border-white/15 pt-5 font-mono text-[10px] uppercase tracking-[.2em] text-white/55">
            <span>Strategy first</span>
            <span>—</span>
            <span>Story-led creative</span>
            <span>—</span>
            <span>Advanced production</span>
            <span>—</span>
            <span>Built to move people</span>
          </div>
        </div>
      </section>

      <section className="border-y border-white/10 bg-secondary px-5 py-20 md:py-28">
        <div className="mx-auto grid max-w-7xl gap-10 md:grid-cols-[.9fr_1.1fr] md:items-end">
          <div>
            <p className="eyebrow">The point of view</p>
            <h2 className="mt-5 font-display text-4xl leading-[.9] md:text-6xl">
              AI can make the image.
              <span className="block text-primary">We make it mean something.</span>
            </h2>
          </div>
          <p className="max-w-2xl text-lg leading-8 text-muted-foreground">
            The difference is not another model or another prompt. It is knowing what to say, who
            needs to hear it, what makes the product desirable and how every touchpoint should feel.
            That is the thinking we bring before production begins.
          </p>
        </div>
      </section>

      <LegacyAdExperiences />

      <section id="services" className="mx-auto max-w-7xl px-5 py-24 md:py-32">
        <div className="flex flex-wrap items-end justify-between gap-8">
          <div>
            <p className="eyebrow">What we create</p>
            <h2 className="mt-5 font-display text-4xl md:text-6xl">One studio. Every dimension.</h2>
          </div>
          <p className="max-w-md text-sm leading-7 text-muted-foreground">
            Choose the outcome you need. We connect strategy, design, production and technology
            around it.
          </p>
        </div>
        <div className="mt-14 grid gap-px overflow-hidden border border-white/10 bg-white/10 md:grid-cols-2 lg:grid-cols-3">
          {services.map(([n, title, description]) => (
            <article
              key={n}
              className="group min-h-64 bg-background p-8 transition hover:bg-white/[.035] md:p-9"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs text-primary">{n}</span>
                <MoveUpRight className="size-4 text-white/35 transition group-hover:-translate-y-1 group-hover:translate-x-1 group-hover:text-primary" />
              </div>
              <h3 className="mt-12 font-display text-3xl transition group-hover:text-primary">
                {title}
              </h3>
              <p className="mt-4 text-sm leading-7 text-muted-foreground">{description}</p>
            </article>
          ))}
        </div>
      </section>

      <section id="selected-work" className="bg-secondary px-5 py-24 md:py-32">
        <div className="mx-auto max-w-7xl">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div>
              <p className="eyebrow">Selected creative worlds</p>
              <h2 className="mt-5 font-display text-4xl md:text-6xl">
                Make the ordinary unforgettable.
              </h2>
            </div>
            <span className="font-mono text-[10px] uppercase tracking-[.2em] text-muted-foreground">
              Strategy / Image / Motion / Digital
            </span>
          </div>
          <div className="mt-14 grid gap-4 md:grid-cols-12">
            <figure className="group relative overflow-hidden md:col-span-7">
              <img
                src={product.url}
                alt="Cinematic product rebranding concept"
                loading="lazy"
                className="aspect-[5/4] w-full object-cover transition duration-700 group-hover:scale-[1.035]"
              />
              <figcaption className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-background/95 to-transparent p-6 pt-20">
                <p className="eyebrow">Product reinvention</p>
                <p className="mt-2 font-display text-2xl">A new world for your product.</p>
              </figcaption>
            </figure>
            <figure className="group relative overflow-hidden md:col-span-5">
              <img
                src={perfume.url}
                alt="Luxury fragrance visual concept"
                loading="lazy"
                className="aspect-[5/4] w-full object-cover transition duration-700 group-hover:scale-[1.035]"
              />
              <figcaption className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent p-6 pt-20">
                <p className="eyebrow">Luxury campaign</p>
                <p className="mt-2 font-display text-2xl">Desire, designed.</p>
              </figcaption>
            </figure>
            <figure className="group relative overflow-hidden md:col-span-5">
              <img
                src={car.url}
                alt="Automotive cinematic campaign concept"
                loading="lazy"
                className="aspect-[5/4] w-full object-cover transition duration-700 group-hover:scale-[1.035]"
              />
              <figcaption className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent p-6 pt-20">
                <p className="eyebrow">Cinematic advertising</p>
                <p className="mt-2 font-display text-2xl">Make them look twice.</p>
              </figcaption>
            </figure>
            <figure className="group relative overflow-hidden md:col-span-7">
              <img
                src={web.url}
                alt="Interactive digital website concept"
                loading="lazy"
                className="aspect-[5/4] w-full object-cover transition duration-700 group-hover:scale-[1.035]"
              />
              <figcaption className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent p-6 pt-20">
                <p className="eyebrow">Digital experience</p>
                <p className="mt-2 font-display text-2xl">Your website should be an experience.</p>
              </figcaption>
            </figure>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5 py-24 md:py-32">
        <div className="grid gap-12 lg:grid-cols-[.8fr_1.2fr]">
          <div>
            <p className="eyebrow">How we work</p>
            <h2 className="mt-5 font-display text-4xl leading-[.9] md:text-6xl">
              The thinking comes first.
            </h2>
            <p className="mt-6 text-sm leading-7 text-muted-foreground">
              We do not start with a tool. We start with the business problem, the audience and the
              story that will make the solution matter.
            </p>
          </div>
          <div className="space-y-8">
            {[
              [
                "01",
                "Understand",
                "Business, product, audience, category and commercial objective.",
              ],
              [
                "02",
                "Find the story",
                "Positioning, creative platform, message and visual direction.",
              ],
              [
                "03",
                "Make it extraordinary",
                "Branding, websites, campaign assets, cinematic films and AI experiences.",
              ],
              [
                "04",
                "Build momentum",
                "Launch, learn and create a consistent content and optimization rhythm.",
              ],
            ].map(([n, title, detail]) => (
              <article
                key={n}
                className="grid grid-cols-[52px_1fr] gap-5 border-t border-white/15 pt-6 md:grid-cols-[80px_1fr]"
              >
                <span className="font-display text-4xl text-primary">{n}</span>
                <div>
                  <h3 className="font-display text-2xl md:text-3xl">{title}</h3>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">{detail}</p>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="border-y border-white/10 bg-secondary px-5 py-24 md:py-28">
        <div className="mx-auto max-w-7xl">
          <div className="flex flex-wrap items-end justify-between gap-8">
            <div>
              <p className="eyebrow">Ways to work together</p>
              <h2 className="mt-5 font-display text-4xl md:text-6xl">Start with the right move.</h2>
            </div>
            <p className="max-w-md text-sm leading-7 text-muted-foreground">
              Clear entry points for a first transformation, a campaign or a long-term creative
              partnership.
            </p>
          </div>
          <div className="mt-12 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {offers.map(([name, detail, price, cta], index) => (
              <article
                key={name}
                className={
                  "flex min-h-[320px] flex-col rounded-2xl border p-7 " +
                  (index === 1
                    ? "border-primary/60 bg-background shadow-glow"
                    : "border-white/10 bg-background")
                }
              >
                <p className="eyebrow">{index === 0 ? "Start here" : "Creative offer"}</p>
                <h3 className="mt-7 font-display text-3xl">{name}</h3>
                <p className="mt-3 text-sm leading-6 text-muted-foreground">{detail}</p>
                <p className="mt-auto pt-8 font-display text-2xl text-primary">{price}</p>
                <Link
                  to="/contact"
                  className="mt-5 inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[.12em] transition hover:text-primary"
                >
                  {cta}
                  <ArrowRight className="size-4" />
                </Link>
              </article>
            ))}
          </div>
          <div className="mt-6 grid gap-4 md:grid-cols-3">
            {[
              ["Brand reinvention", "From $2,500"],
              ["Cinematic website", "From $3,500"],
              ["Brand launch", "From $7,500"],
            ].map(([name, price]) => (
              <div
                key={name}
                className="flex items-center justify-between gap-4 rounded-xl border border-white/10 bg-background px-6 py-5"
              >
                <span className="text-sm">{name}</span>
                <span className="font-display text-xl text-primary">{price}</span>
              </div>
            ))}
          </div>
          <p className="mt-5 text-xs leading-5 text-muted-foreground">
            Starting prices are indicative. Final scope and deliverables are confirmed after
            discovery.
          </p>
        </div>
      </section>

      <section className="mx-auto grid max-w-7xl gap-10 px-5 py-24 md:grid-cols-[.65fr_1.35fr] md:items-center md:py-32">
        <div className="relative mx-auto w-full max-w-sm overflow-hidden rounded-2xl">
          <img
            src={founder.url}
            alt="Trinity Ad creative founder portrait"
            loading="lazy"
            className="aspect-[4/5] w-full object-cover grayscale"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-background/80 to-transparent" />
          <span className="absolute bottom-5 left-5 font-mono text-[10px] uppercase tracking-[.2em]">
            Founder / Creative direction
          </span>
        </div>
        <div>
          <p className="eyebrow">The human behind the intelligence</p>
          <h2 className="mt-5 font-display text-4xl leading-[.9] md:text-6xl">
            Technology changes.
            <span className="block text-primary">The power of a great idea doesn't.</span>
          </h2>
          <p className="mt-7 max-w-2xl text-lg leading-8 text-muted-foreground">
            Trinity Ad brings advertising strategy, creative direction and a deep understanding of
            storytelling to every project. AI gives us new ways to create. Human judgement decides
            what is worth creating.
          </p>
          <p className="mt-5 font-display text-2xl">Tell the story differently.</p>
          <Link
            to="/contact"
            className="mt-8 inline-flex items-center gap-3 rounded-full bg-primary px-7 py-4 text-xs font-bold uppercase tracking-[.16em] text-primary-foreground"
          >
            Let's build something <ArrowUpRight className="size-4" />
          </Link>
        </div>
      </section>

      <section className="relative overflow-hidden px-5 py-24 md:py-32">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_75%_50%,rgba(255,106,0,.14),transparent_48%)]" />
        <div className="relative mx-auto max-w-7xl">
          <p className="eyebrow">The next layer</p>
          <h2 className="mt-5 max-w-4xl font-display text-4xl md:text-6xl">
            Now give your brand an intelligence of its own.
          </h2>
          <p className="mt-5 max-w-2xl text-sm leading-7 text-muted-foreground">
            Bring your strategy, product knowledge and customer experience into an AI agent built
            specifically for your business.
          </p>
          <Link
            to="/ai"
            className="mt-8 inline-flex items-center gap-3 rounded-full border border-primary px-7 py-4 text-xs font-bold uppercase tracking-[.16em] text-primary transition hover:bg-primary hover:text-primary-foreground"
          >
            Discover Trinity AI <Sparkles className="size-4" />
          </Link>
        </div>
      </section>
    </>
  );
}
