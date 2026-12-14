import { useState } from "react";
import { ArrowRight, Check, Sparkles } from "lucide-react";
import { Link } from "@tanstack/react-router";

const scenarios = [
  {
    title: "Grow sales",
    observation: "A customer has asked about a product but has not purchased.",
    work: "Review the product information and prepare a relevant follow-up for your approval.",
    outcome: "A ready-to-review response, with the customer and source identified.",
  },
  {
    title: "Get time back",
    observation: "A recorded task is overdue and a business decision is waiting.",
    work: "Prioritize the outstanding work and bring the decision to your attention.",
    outcome: "A short briefing with the next priorities, rather than another dashboard to search.",
  },
  {
    title: "Build a stronger brand",
    observation: "A new product launch needs a distinctive campaign.",
    work: "Use the approved business context to prepare a creative brief for Trinity Ad.",
    outcome: "A strategy-led project brief, ready for a human creative review.",
  },
];

export function TrinityExperienceDemo() {
  const [index, setIndex] = useState(0);
  const [reviewed, setReviewed] = useState(false);
  const scenario = scenarios[index] ?? scenarios[0];
  if (!scenario) return null;
  return (
    <section className="border-y border-border bg-secondary px-5 py-20 md:py-28">
      <div className="mx-auto grid max-w-7xl gap-10 lg:grid-cols-[.8fr_1.2fr] lg:items-center">
        <div>
          <p className="eyebrow">Meet TRINITY / Interactive preview</p>
          <h2 className="mt-5 font-display text-5xl leading-[.9] md:text-7xl">
            Less prompting. <span className="block text-primary">More living.</span>
          </h2>
          <p className="mt-5 max-w-lg text-sm leading-7 text-muted-foreground">
            Imagine opening your business and finding what needs your attention already organized.
            Explore an illustrative journey below. Real execution depends on your connected systems,
            permissions and subscription access.
          </p>
          <div className="mt-8 flex flex-wrap gap-2">
            {scenarios.map((item, position) => (
              <button
                key={item.title}
                type="button"
                aria-pressed={index === position}
                onClick={() => {
                  setIndex(position);
                  setReviewed(false);
                }}
                className={`rounded-full border px-4 py-2 text-xs font-semibold ${index === position ? "border-primary text-primary" : "border-border text-muted-foreground"}`}
              >
                {item.title}
              </button>
            ))}
          </div>
          <Link
            to="/contact"
            className="mt-8 inline-flex items-center gap-2 rounded-full bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground"
          >
            Build my business intelligence <ArrowRight className="size-4" />
          </Link>
        </div>
        <div className="relative isolate overflow-hidden rounded-3xl border border-primary/30 bg-background p-6 md:p-9">
          <div className="pointer-events-none absolute inset-0 -z-10 trinity-glow-panel" />
          <p className="flex items-center gap-2 text-xs font-bold tracking-widest text-primary">
            <Sparkles className="size-5" /> TRINITY
          </p>
          <p className="mt-4 font-display text-3xl">Here's what I noticed.</p>
          <p className="mt-3 text-sm leading-6">{scenario.observation}</p>
          <div className="mt-6 space-y-3">
            <article className="rounded-xl border border-border p-4">
              <p className="eyebrow">Proposed specialist work</p>
              <p className="mt-2 text-sm">{scenario.work}</p>
            </article>
            <article className="rounded-xl border border-border p-4">
              <p className="eyebrow">Expected deliverable</p>
              <p className="mt-2 text-sm">{scenario.outcome}</p>
            </article>
          </div>
          <button
            type="button"
            disabled={reviewed}
            onClick={() => setReviewed(true)}
            className="mt-6 inline-flex items-center gap-2 rounded-full border border-primary px-5 py-2.5 text-xs font-semibold text-primary disabled:opacity-70"
          >
            {reviewed ? (
              <>
                <Check className="size-4" /> Preview acknowledged
              </>
            ) : (
              <>
                Review suggested next step <ArrowRight className="size-4" />
              </>
            )}
          </button>
          <p role="status" className="mt-4 text-xs text-muted-foreground">
            {reviewed
              ? "You've reviewed a sample decision. Nothing was sent or executed."
              : "Illustrative scenario · no customer data or live action."}
          </p>
        </div>
      </div>
    </section>
  );
}
