import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowRight,
  ArrowUpRight,
  Bot,
  CalendarCheck,
  Check,
  Headset,
  ShoppingBag,
  Workflow,
} from "lucide-react";
import web from "@/assets/web.jpg.asset.json";

export const Route = createFileRoute("/agents")({
  component: Agents,
  head: () => ({
    meta: [
      { title: "AI Agent Catalogue — Trinity AI" },
      {
        name: "description",
        content:
          "Explore business AI agent blueprints for sales, lead qualification, booking and customer experience. Every deployment is configured around your brand and systems.",
      },
      { property: "og:title", content: "AI Agents built for the way your business works" },
      {
        property: "og:description",
        content: "Purpose-built sales, booking and customer experience agents.",
      },
      { property: "og:url", content: "/agents" },
    ],
    links: [{ rel: "canonical", href: "/agents" }],
  }),
});

const agentBlueprints = [
  {
    number: "01",
    name: "Sales Concierge",
    audience: "E-commerce · Retail · Product brands",
    description:
      "A product-aware sales assistant that helps customers choose confidently and moves qualified demand towards purchase.",
    outcomes: [
      "Answers questions from approved product knowledge",
      "Recommends relevant products and alternatives",
      "Handles common objections and captures buying intent",
      "Routes qualified leads to your CRM or sales team",
    ],
    icon: ShoppingBag,
    tag: "Commerce",
  },
  {
    number: "02",
    name: "Lead & Booking Agent",
    audience: "Professional services · Clinics · Hospitality · Local businesses",
    description:
      "A responsive front desk that qualifies enquiries, guides prospects and connects them to the right appointment or next step.",
    outcomes: [
      "Qualifies enquiries using your criteria",
      "Guides customers through booking workflows",
      "Answers service and availability questions using connected data",
      "Sends structured handoffs and follow-ups to your team",
    ],
    icon: CalendarCheck,
    tag: "Conversion",
  },
  {
    number: "03",
    name: "Customer Experience Agent",
    audience: "Service teams · Subscription businesses · Support operations",
    description:
      "A first-line customer experience assistant that resolves routine questions and knows when a person should take over.",
    outcomes: [
      "Uses approved policies and support knowledge",
      "Classifies requests and gathers relevant context",
      "Escalates exceptions and sensitive conversations",
      "Connects with support tools where integrations are available",
    ],
    icon: Headset,
    tag: "Experience",
  },
];

function Agents() {
  return (
    <>
      <section className="relative isolate flex min-h-[76svh] items-end overflow-hidden bg-background pb-16 pt-32 md:pb-24">
        <img
          src={web.url}
          alt="A digital interface for intelligent customer experiences"
          className="absolute inset-0 size-full object-cover opacity-35"
          fetchPriority="high"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-background via-background/90 to-background/40" />
        <div className="relative mx-auto w-full max-w-7xl px-5">
          <p className="eyebrow">TRINITY AI / AGENT CATALOGUE</p>
          <h1 className="mt-6 max-w-5xl font-display text-[clamp(3.6rem,9vw,9rem)] leading-[.83]">
            Not another chatbot.<span className="block text-primary">A better way to work.</span>
          </h1>
          <p className="mt-8 max-w-2xl text-lg leading-8 text-muted-foreground">
            Start with a proven agent blueprint. Then make it yours: your knowledge, your voice,
            your rules, your integrations and your customer journey.
          </p>
          <div className="mt-9 flex flex-wrap gap-3">
            <Link
              to="/contact"
              className="inline-flex items-center gap-3 rounded-full bg-primary px-7 py-4 text-xs font-bold uppercase tracking-[.16em] text-primary-foreground"
            >
              Find my agent <ArrowUpRight className="size-4" />
            </Link>
            <Link
              to="/ai"
              className="inline-flex items-center gap-3 rounded-full border border-white/20 px-7 py-4 text-xs font-bold uppercase tracking-[.16em]"
            >
              How Trinity AI works <ArrowRight className="size-4" />
            </Link>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5 py-24 md:py-32">
        <div className="mb-14 flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="eyebrow">Agent blueprints</p>
            <h2 className="mt-5 font-display text-4xl md:text-6xl">
              Choose the job.<span className="block text-primary">We shape the intelligence.</span>
            </h2>
          </div>
          <p className="max-w-md text-sm leading-7 text-muted-foreground">
            These are starting architectures, not rigid templates. Each deployment is scoped against
            your real workflows, data permissions and provider costs.
          </p>
        </div>
        <div className="space-y-5">
          {agentBlueprints.map((agent) => {
            const Icon = agent.icon;
            return (
              <article
                key={agent.number}
                className="grid gap-8 rounded-2xl border border-white/10 bg-card p-7 md:grid-cols-[.9fr_1.1fr] md:p-10"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs text-primary">
                      {agent.number} / {agent.tag}
                    </span>
                    <Icon className="size-7 text-primary" />
                  </div>
                  <h3 className="mt-9 font-display text-4xl md:text-5xl">{agent.name}</h3>
                  <p className="mt-3 text-xs uppercase tracking-[.12em] text-muted-foreground">
                    {agent.audience}
                  </p>
                  <p className="mt-6 max-w-lg text-sm leading-7 text-muted-foreground">
                    {agent.description}
                  </p>
                  <Link
                    to="/contact"
                    className="mt-8 inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[.15em] text-primary"
                  >
                    Configure this agent <ArrowUpRight className="size-4" />
                  </Link>
                </div>
                <div className="rounded-xl border border-white/10 bg-background p-6 md:p-8">
                  <p className="font-mono text-[10px] uppercase tracking-[.2em] text-white/45">
                    Designed outcomes
                  </p>
                  <ul className="mt-6 grid gap-4 sm:grid-cols-2">
                    {agent.outcomes.map((outcome) => (
                      <li
                        key={outcome}
                        className="flex gap-3 text-sm leading-6 text-muted-foreground"
                      >
                        <Check className="mt-1 size-4 shrink-0 text-primary" />
                        {outcome}
                      </li>
                    ))}
                  </ul>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <section className="border-y border-white/10 bg-secondary px-5 py-24 md:py-28">
        <div className="mx-auto grid max-w-7xl gap-12 md:grid-cols-2">
          <div>
            <p className="eyebrow">A system, not a widget</p>
            <h2 className="mt-5 font-display text-4xl md:text-6xl">
              Your agent should know its role — and its limits.
            </h2>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <article className="rounded-xl border border-white/10 bg-background p-6">
              <Bot className="size-6 text-primary" />
              <h3 className="mt-5 font-display text-2xl">Knowledge</h3>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">
                Approved information, structured content and clear source ownership.
              </p>
            </article>
            <article className="rounded-xl border border-white/10 bg-background p-6">
              <Workflow className="size-6 text-primary" />
              <h3 className="mt-5 font-display text-2xl">Integrations</h3>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">
                Only the tools and actions your use case requires and is authorized to use.
              </p>
            </article>
            <article className="rounded-xl border border-white/10 bg-background p-6">
              <Check className="size-6 text-primary" />
              <h3 className="mt-5 font-display text-2xl">Guardrails</h3>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">
                Defined permissions, escalation paths, test cases and approval rules.
              </p>
            </article>
            <article className="rounded-xl border border-white/10 bg-background p-6">
              <Headset className="size-6 text-primary" />
              <h3 className="mt-5 font-display text-2xl">Human handoff</h3>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">
                Your team stays in control of exceptions, commitments and sensitive decisions.
              </p>
            </article>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5 py-24 md:py-32">
        <div className="grid gap-8 rounded-2xl border border-primary/40 trinity-glow-panel p-8 md:grid-cols-[1fr_auto] md:items-center md:p-12">
          <div>
            <p className="eyebrow">Make it yours</p>
            <h2 className="mt-5 max-w-3xl font-display text-4xl md:text-6xl">
              The best agent starts with understanding your business.
            </h2>
            <p className="mt-5 max-w-2xl text-sm leading-7 text-muted-foreground">
              Trinity Ad shapes the strategy and brand intelligence. Trinity AI builds the agent,
              connects the systems and manages the ongoing operation.
            </p>
          </div>
          <Link
            to="/contact"
            className="inline-flex items-center justify-center gap-3 rounded-full bg-primary px-7 py-4 text-xs font-bold uppercase tracking-[.16em] text-primary-foreground"
          >
            Request a blueprint <ArrowUpRight className="size-4" />
          </Link>
        </div>
      </section>
    </>
  );
}
