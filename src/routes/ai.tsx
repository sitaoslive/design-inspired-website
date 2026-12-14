import { TrinityExperienceDemo } from "@/components/site/TrinityExperienceDemo";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowRight,
  ArrowUpRight,
  Bot,
  Check,
  MessageSquareText,
  ShieldCheck,
  Workflow,
} from "lucide-react";
import header from "@/assets/header.jpg.asset.json";
import web from "@/assets/web.jpg.asset.json";

export const Route = createFileRoute("/ai")({
  component: TrinityAI,
  head: () => ({
    meta: [
      { title: "Trinity AI — Intelligent agents built around your business" },
      {
        name: "description",
        content:
          "Deploy business-specific AI agents, automate customer journeys and connect your systems. Strategically designed by Trinity, built to work in your business.",
      },
      { property: "og:title", content: "Trinity AI — Intelligence that works" },
      {
        property: "og:description",
        content: "AI agents and intelligent systems designed around your business.",
      },
      { property: "og:url", content: "/ai" },
    ],
    links: [{ rel: "canonical", href: "/ai" }],
  }),
});

const outcomes = [
  "Answer product and service questions with your approved business knowledge.",
  "Qualify enquiries and route high-intent opportunities to your team.",
  "Recommend the right next step, product or service.",
  "Connect conversations to your CRM and existing workflows.",
  "Escalate sensitive or complex requests to a human.",
  "Learn from approved updates, performance signals and new business information.",
];

function TrinityAI() {
  return (
    <>
      <section className="relative isolate flex min-h-[88svh] items-end overflow-hidden bg-background pb-16 pt-32 md:pb-24">
        <img
          src={header.url}
          alt="Cinematic production environment"
          className="absolute inset-0 size-full object-cover opacity-45"
          fetchPriority="high"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-background via-background/85 to-background/35" />
        <div className="absolute inset-0 vignette" />
        <div className="absolute inset-0 film-grain" />
        <div className="relative mx-auto grid w-full max-w-7xl gap-12 px-5 lg:grid-cols-[1.2fr_.8fr] lg:items-end">
          <div>
            <p className="eyebrow">TRINITY AI / INTELLIGENT SYSTEMS</p>
            <h1 className="mt-6 max-w-5xl font-display text-[clamp(3.5rem,8vw,8.5rem)] leading-[.84]">
              Intelligence that understands
              <span className="block text-primary">what it's here to do.</span>
            </h1>
            <p className="mt-8 max-w-2xl text-lg leading-8 text-muted-foreground">
              AI agents should do more than respond. They should understand your products, your
              customers, your processes and the outcomes your business needs.
            </p>
            <div className="mt-9 flex flex-wrap gap-3">
              <Link
                to="/agents"
                className="inline-flex items-center gap-3 rounded-full bg-primary px-7 py-4 text-xs font-bold uppercase tracking-[.16em] text-primary-foreground transition hover:brightness-110"
              >
                Explore AI agents <ArrowUpRight className="size-4" />
              </Link>
              <Link
                to="/contact"
                className="inline-flex items-center gap-3 rounded-full border border-white/20 px-7 py-4 text-xs font-bold uppercase tracking-[.16em] transition hover:border-primary hover:text-primary"
              >
                Build a custom system <ArrowRight className="size-4" />
              </Link>
            </div>
          </div>
          <div className="relative mx-auto w-full max-w-md overflow-hidden rounded-2xl border border-white/15 bg-black/55 p-5 shadow-2xl backdrop-blur-xl">
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[.22em] text-primary">
                  Trinity intelligence layer
                </p>
                <p className="mt-1 text-sm font-semibold">Business context connected</p>
              </div>
              <span className="size-2 rounded-full bg-primary trinity-status-light" />
            </div>
            <div className="mt-5 space-y-3">
              {[
                ["01", "Understand", "Brand, products, policies and audience"],
                ["02", "Reason", "Intent, context and next-best action"],
                ["03", "Execute", "Approved tools, CRM and workflows"],
              ].map(([n, title, detail]) => (
                <div
                  key={n}
                  className="flex gap-4 rounded-xl border border-white/10 bg-white/[.035] p-4"
                >
                  <span className="font-mono text-xs text-primary">{n}</span>
                  <div>
                    <p className="text-sm font-semibold">{title}</p>
                    <p className="mt-1 text-xs text-white/50">{detail}</p>
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-5 font-mono text-[10px] uppercase tracking-[.18em] text-white/35">
              Illustrative operating model · not a live customer session
            </p>
          </div>
        </div>
      </section>

      <TrinityExperienceDemo />

      <section className="border-y border-white/10 bg-secondary px-5 py-20 md:py-28">
        <div className="mx-auto grid max-w-7xl gap-12 md:grid-cols-[.85fr_1.15fr]">
          <div>
            <p className="eyebrow">Beyond generic chatbots</p>
            <h2 className="mt-5 font-display text-4xl leading-[.92] md:text-6xl">
              Built around your business.
              <span className="block text-primary">Not a template.</span>
            </h2>
            <p className="mt-6 max-w-md text-sm leading-7 text-muted-foreground">
              We map the real customer journey, the knowledge your team relies on and the decisions
              your agent is allowed to make. The result is an operating assistant with a defined
              role, clear boundaries and useful integrations.
            </p>
            <Link
              to="/ad"
              className="mt-8 inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[.15em] text-primary hover:text-foreground"
            >
              The human strategy behind the AI <ArrowUpRight className="size-4" />
            </Link>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <article className="rounded-2xl border border-white/10 bg-background p-7">
              <Bot className="size-7 text-primary" />
              <h3 className="mt-6 font-display text-2xl">Purpose-built agents</h3>
              <p className="mt-3 text-sm leading-6 text-muted-foreground">
                Defined roles, business knowledge, conversation logic and escalation paths.
              </p>
            </article>
            <article className="rounded-2xl border border-white/10 bg-background p-7">
              <Workflow className="size-7 text-primary" />
              <h3 className="mt-6 font-display text-2xl">Connected workflows</h3>
              <p className="mt-3 text-sm leading-6 text-muted-foreground">
                CRM, calendars, approved APIs and automations connected to real business processes.
              </p>
            </article>
            <article className="rounded-2xl border border-white/10 bg-background p-7">
              <MessageSquareText className="size-7 text-primary" />
              <h3 className="mt-6 font-display text-2xl">Better conversations</h3>
              <p className="mt-3 text-sm leading-6 text-muted-foreground">
                Product-aware answers, lead qualification and a consistent brand voice.
              </p>
            </article>
            <article className="rounded-2xl border border-white/10 bg-background p-7">
              <ShieldCheck className="size-7 text-primary" />
              <h3 className="mt-6 font-display text-2xl">Human control</h3>
              <p className="mt-3 text-sm leading-6 text-muted-foreground">
                Permission boundaries, approval gates and handoff when a human should decide.
              </p>
            </article>
          </div>
        </div>
      </section>

      <section className="mx-auto grid max-w-7xl gap-12 px-5 py-24 md:grid-cols-2 md:items-center md:py-32">
        <div className="relative overflow-hidden rounded-2xl border border-white/10">
          <img
            src={web.url}
            alt="A digital experience designed around a brand"
            loading="lazy"
            className="aspect-[4/5] w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/10 to-transparent" />
          <div className="absolute bottom-0 left-0 right-0 p-7">
            <p className="eyebrow">The Trinity difference</p>
            <p className="mt-3 font-display text-3xl">Human thinking. Intelligent execution.</p>
          </div>
        </div>
        <div>
          <p className="eyebrow">What your agent can do</p>
          <h2 className="mt-5 font-display text-4xl leading-[.92] md:text-6xl">
            Useful from the first conversation.
          </h2>
          <ul className="mt-9 space-y-4">
            {outcomes.map((item) => (
              <li key={item} className="flex gap-3 text-sm leading-6 text-muted-foreground">
                <Check className="mt-1 size-4 shrink-0 text-primary" /> {item}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="border-y border-white/10 bg-secondary px-5 py-24 md:py-28">
        <div className="mx-auto max-w-7xl">
          <p className="eyebrow">A considered build. A connected result.</p>
          <h2 className="mt-5 max-w-4xl font-display text-4xl leading-[.9] md:text-6xl">
            The intelligence is designed before it is deployed.
          </h2>
          <div className="mt-14 grid gap-8 md:grid-cols-3">
            {[
              [
                "01",
                "Discover",
                "We map your business, customer journeys, knowledge, goals and constraints.",
              ],
              [
                "02",
                "Design & build",
                "We shape the agent's role, voice, decision rules, integrations and human handoffs.",
              ],
              [
                "03",
                "Launch & improve",
                "We test real scenarios, deploy with clear controls and refine using approved performance evidence.",
              ],
            ].map(([n, title, detail]) => (
              <article key={n} className="border-t border-primary/60 pt-6">
                <span className="font-mono text-xs text-primary">{n}</span>
                <h3 className="mt-5 font-display text-3xl">{title}</h3>
                <p className="mt-4 max-w-sm text-sm leading-7 text-muted-foreground">{detail}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto grid max-w-7xl gap-8 px-5 py-24 lg:grid-cols-[1fr_1fr] lg:items-stretch">
        <article className="flex flex-col rounded-2xl border border-primary/40 bg-card p-8 md:p-10">
          <p className="eyebrow">Managed agent implementation</p>
          <h2 className="mt-5 font-display text-4xl md:text-5xl">
            A dedicated AI agent for your business.
          </h2>
          <p className="mt-5 text-sm leading-7 text-muted-foreground">
            A managed starting point for businesses that want a purpose-built agent, implementation
            support and ongoing care.
          </p>
          <div className="mt-8 flex flex-wrap items-end gap-x-8 gap-y-3">
            <div>
              <p className="text-xs uppercase tracking-widest text-muted-foreground">
                Implementation
              </p>
              <p className="mt-1 font-display text-4xl text-primary">From $1,500</p>
            </div>
            <div>
              <p className="text-xs uppercase tracking-widest text-muted-foreground">
                Ongoing care
              </p>
              <p className="mt-1 font-display text-4xl">
                $149<span className="font-sans text-sm text-muted-foreground"> / mo</span>
              </p>
            </div>
          </div>
          <p className="mt-4 text-xs leading-5 text-muted-foreground">
            Starting prices from the managed-agent offer. Final scope, integrations, usage limits
            and support are confirmed before checkout.
          </p>
          <Link
            to="/contact"
            className="mt-auto inline-flex w-fit items-center gap-3 rounded-full bg-primary px-6 py-3.5 text-xs font-bold uppercase tracking-[.15em] text-primary-foreground transition hover:brightness-110"
          >
            Request your agent blueprint <ArrowUpRight className="size-4" />
          </Link>
        </article>
        <article className="flex flex-col rounded-2xl border border-white/10 bg-background p-8 md:p-10">
          <p className="eyebrow">Subscriptions & access</p>
          <h2 className="mt-5 font-display text-4xl md:text-5xl">
            The right level of intelligence. As you grow.
          </h2>
          <p className="mt-5 text-sm leading-7 text-muted-foreground">
            Choose an ongoing agent subscription shaped around the number of agents, channels,
            monthly usage, integrations and support your business needs.
          </p>
          <div className="mt-8 space-y-4">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <span className="text-sm">Essential</span>
              <span className="text-xs text-muted-foreground">One focused workflow</span>
            </div>
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <span className="text-sm">Growth</span>
              <span className="text-xs text-muted-foreground">Connected customer journeys</span>
            </div>
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <span className="text-sm">Scale</span>
              <span className="text-xs text-muted-foreground">Multi-agent operations</span>
            </div>
          </div>
          <p className="mt-5 text-xs leading-5 text-muted-foreground">
            Subscription limits and pricing are scoped to actual provider costs and your approved
            use case. No artificial unlimited-use promise.
          </p>
          <Link
            to="/contact"
            className="mt-auto inline-flex w-fit items-center gap-3 rounded-full border border-white/20 px-6 py-3.5 text-xs font-bold uppercase tracking-[.15em] transition hover:border-primary hover:text-primary"
          >
            Design my subscription <ArrowUpRight className="size-4" />
          </Link>
        </article>
      </section>

      <section className="relative overflow-hidden px-5 py-24 md:py-32">
        <div className="absolute inset-0 trinity-glow-panel" />
        <div className="relative mx-auto flex max-w-7xl flex-col gap-8 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="eyebrow">More than agents</p>
            <h2 className="mt-5 max-w-3xl font-display text-4xl md:text-6xl">
              Need the brand, the website and the intelligence behind it?
            </h2>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link
              to="/ad"
              className="rounded-full bg-primary px-6 py-3.5 text-xs font-bold uppercase tracking-widest text-primary-foreground"
            >
              Meet Trinity Ad
            </Link>
            <Link
              to="/studios"
              className="rounded-full border border-white/20 px-6 py-3.5 text-xs font-bold uppercase tracking-widest"
            >
              Explore AI studios
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
