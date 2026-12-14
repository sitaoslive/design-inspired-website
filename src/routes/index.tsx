import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowDown, ArrowRight, ArrowUpRight, Sparkles } from "lucide-react";
import header from "@/assets/header.jpg.asset.json";
import product from "@/assets/product.jpg.asset.json";
import web from "@/assets/web.jpg.asset.json";

export const Route = createFileRoute("/")({
  component: TrinityHome,
  head: () => ({
    meta: [
      { title: "Trinity — Intelligence that works. Creativity that moves people." },
      {
        name: "description",
        content:
          "One connected company. Trinity AI builds intelligent business systems and AI agents. Trinity Ad transforms brands through strategy, design, websites and cinematic advertising.",
      },
      { property: "og:title", content: "Trinity — Intelligence × Creativity" },
      {
        property: "og:description",
        content: "Two disciplines. One extraordinary advantage for your business.",
      },
      { property: "og:url", content: "/" },
    ],
    links: [{ rel: "canonical", href: "/" }],
  }),
});

function TrinityHome() {
  const [active, setActive] = useState<"ai" | "ad" | null>(null);

  return (
    <>
      <section className="trinity-home-hero relative isolate min-h-[100svh] overflow-hidden bg-background">
        <div
          className="division-split grid min-h-[100svh] grid-cols-1 md:grid-cols-2"
          data-active={active ?? "none"}
        >
          <Link
            to="/ai"
            aria-label="Explore Trinity AI — intelligent systems and AI agents"
            className="division-panel division-panel-ai group"
            onMouseEnter={() => setActive("ai")}
            onMouseLeave={() => setActive(null)}
            onFocus={() => setActive("ai")}
            onBlur={() => setActive(null)}
          >
            <img
              src={web.url}
              alt="An immersive digital interface representing intelligent business systems"
              className="division-panel-media"
              fetchPriority="high"
            />
            <div className="division-panel-wash" />
            <div className="division-panel-content">
              <div className="flex items-center justify-between gap-4">
                <span className="eyebrow">01 / TRINITY AI</span>
                <span className="division-index">INTELLIGENCE SYSTEMS</span>
              </div>
              <div className="max-w-[660px]">
                <p className="division-kicker">Make intelligence work for you.</p>
                <h1 className="division-title">
                  Your business.
                  <span>With intelligence.</span>
                </h1>
                <p className="division-description">
                  AI agents, intelligent workflows and connected systems built around the way your
                  business actually works.
                </p>
                <span className="division-action">
                  Explore Trinity AI <ArrowUpRight className="size-5" />
                </span>
              </div>
              <div className="division-bottomline">
                <span>AI AGENTS</span>
                <i /> <span>AUTOMATION</span>
                <i /> <span>INTELLIGENT SYSTEMS</span>
              </div>
            </div>
            <span className="division-corner-mark" aria-hidden="true">
              T / 01
            </span>
          </Link>

          <Link
            to="/ad"
            aria-label="Explore Trinity Ad — creative strategy and production"
            className="division-panel division-panel-ad group"
            onMouseEnter={() => setActive("ad")}
            onMouseLeave={() => setActive(null)}
            onFocus={() => setActive("ad")}
            onBlur={() => setActive(null)}
          >
            <img
              src={product.url}
              alt="Cinematic product photography with dramatic studio lighting"
              className="division-panel-media"
              fetchPriority="high"
            />
            <div className="division-panel-wash" />
            <div className="division-panel-content">
              <div className="flex items-center justify-between gap-4">
                <span className="eyebrow">02 / TRINITY AD</span>
                <span className="division-index">CREATIVE INTELLIGENCE</span>
              </div>
              <div className="max-w-[660px]">
                <p className="division-kicker">Make the world feel something.</p>
                <h2 className="division-title">
                  Your brand.
                  <span>Impossible to ignore.</span>
                </h2>
                <p className="division-description">
                  Strategy, reinvention, cinematic advertising and digital experiences shaped by
                  human imagination and produced with advanced AI.
                </p>
                <span className="division-action">
                  Enter Trinity Ad <ArrowUpRight className="size-5" />
                </span>
              </div>
              <div className="division-bottomline">
                <span>BRAND STRATEGY</span>
                <i /> <span>CAMPAIGNS</span>
                <i /> <span>EXPERIENCES</span>
              </div>
            </div>
            <span className="division-corner-mark" aria-hidden="true">
              T / 02
            </span>
          </Link>
        </div>

        <div className="division-center-mark" aria-hidden="true">
          <span>+</span>
        </div>
        <div className="division-hero-brand" aria-label="Trinity">
          <span className="division-brand-symbol">
            <Sparkles className="size-4" />
          </span>
          <span>TRINITY</span>
          <span className="division-brand-sub">
            AI <b>×</b> AD
          </span>
        </div>
        <div className="division-scroll-cue">
          <span>SCROLL TO DISCOVER</span>
          <ArrowDown className="size-3.5" />
        </div>
      </section>

      <section className="border-t border-white/10 bg-background px-5 py-24 md:py-32">
        <div className="mx-auto grid max-w-7xl gap-12 md:grid-cols-[.9fr_1.1fr] md:items-end">
          <div>
            <p className="eyebrow">One company. Two disciplines.</p>
            <h2 className="mt-6 font-display text-[clamp(2.8rem,6vw,6.5rem)] leading-[.88]">
              Human judgement.
              <span className="block text-primary">Machine scale.</span>
            </h2>
          </div>
          <div className="max-w-2xl">
            <p className="text-xl leading-relaxed text-muted-foreground md:text-2xl">
              Technology can generate an answer. Knowing what your business actually needs takes
              understanding, taste and strategy. Trinity brings both together.
            </p>
            <p className="mt-6 max-w-xl text-sm leading-7 text-muted-foreground">
              Trinity Ad finds the story, the positioning and the experience that make your business
              matter. Trinity AI turns that intelligence into agents and systems that work across
              your customer journey.
            </p>
          </div>
        </div>
      </section>

      <section className="bg-secondary px-5 py-20 md:py-28">
        <div className="mx-auto max-w-7xl">
          <div className="mb-12 flex flex-wrap items-end justify-between gap-6">
            <div>
              <p className="eyebrow">The connected advantage</p>
              <h2 className="mt-4 font-display text-4xl md:text-6xl">From strategy to systems.</h2>
            </div>
            <p className="max-w-md text-sm leading-6 text-muted-foreground">
              Work with either division on its own, or bring them together for a complete
              brand-to-agent transformation.
            </p>
          </div>
          <div className="grid gap-px overflow-hidden border border-white/10 bg-white/10 md:grid-cols-3">
            <article className="bg-background p-8 md:p-10">
              <span className="font-mono text-xs text-primary">01 / UNDERSTAND</span>
              <h3 className="mt-8 font-display text-3xl">Find the real opportunity.</h3>
              <p className="mt-4 text-sm leading-7 text-muted-foreground">
                We understand your product, audience, commercial goals and the moments that shape
                customer decisions.
              </p>
            </article>
            <article className="bg-background p-8 md:p-10">
              <span className="font-mono text-xs text-primary">02 / DESIGN</span>
              <h3 className="mt-8 font-display text-3xl">Give it a point of view.</h3>
              <p className="mt-4 text-sm leading-7 text-muted-foreground">
                We create the brand language, experience and intelligence blueprint that make the
                solution specific to your business.
              </p>
            </article>
            <article className="bg-background p-8 md:p-10">
              <span className="font-mono text-xs text-primary">03 / BUILD</span>
              <h3 className="mt-8 font-display text-3xl">Make it work in the world.</h3>
              <p className="mt-4 text-sm leading-7 text-muted-foreground">
                We produce the experience, deploy the systems and keep improving them with
                measurable feedback.
              </p>
            </article>
          </div>
          <div className="mt-10 flex flex-wrap gap-3">
            <Link
              to="/ai"
              className="inline-flex items-center gap-3 rounded-full bg-primary px-6 py-3.5 text-xs font-bold uppercase tracking-[.16em] text-primary-foreground transition hover:brightness-110"
            >
              Build with Trinity AI <ArrowRight className="size-4" />
            </Link>
            <Link
              to="/ad"
              className="inline-flex items-center gap-3 rounded-full border border-white/20 px-6 py-3.5 text-xs font-bold uppercase tracking-[.16em] transition hover:border-primary hover:text-primary"
            >
              Create with Trinity Ad <ArrowRight className="size-4" />
            </Link>
          </div>
        </div>
      </section>

      <section className="relative overflow-hidden px-5 py-24 md:py-32">
        <img
          src={header.url}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 size-full object-cover opacity-20"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-background via-background/90 to-background/70" />
        <div className="relative mx-auto max-w-7xl">
          <p className="eyebrow">The next move is yours</p>
          <h2 className="mt-5 max-w-4xl font-display text-[clamp(3rem,8vw,8rem)] leading-[.86]">
            Don't just keep up.
            <span className="block text-primary">Change the game.</span>
          </h2>
          <div className="mt-10 flex flex-wrap items-center gap-6">
            <Link
              to="/contact"
              className="inline-flex items-center gap-3 rounded-full bg-primary px-7 py-4 text-xs font-bold uppercase tracking-[.18em] text-primary-foreground transition hover:brightness-110"
            >
              Start a conversation <ArrowUpRight className="size-4" />
            </Link>
            <span className="text-xs uppercase tracking-[.18em] text-muted-foreground">
              One Trinity. More possibility.
            </span>
          </div>
        </div>
      </section>
    </>
  );
}
