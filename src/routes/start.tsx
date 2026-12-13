import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { PageHero } from "@/components/site/ui";
import { PlanBuilder } from "@/components/site/PlanBuilder";
import { studioNames } from "@/lib/plan-schema";

export const Route = createFileRoute("/start")({
  validateSearch: z.object({ studio: z.string().optional() }),
  component: Start,
  head: () => ({
    meta: [
      { title: "Start your project — Trinity AI" },
      { name: "description", content: "Describe your goals, pick a studio and share references. Our AI Creative Director builds your tailored project plan." },
      { property: "og:title", content: "Start your project — Trinity AI" },
      { property: "og:description", content: "Get a tailored AI creative project plan in under a minute." },
      { property: "og:url", content: "/start" },
    ],
    links: [{ rel: "canonical", href: "/start" }],
  }),
});

function Start() {
  const { studio } = Route.useSearch();
  const initial = studio && studioNames.includes(studio) ? studio : "AI Creative Director";
  return (
    <>
      <PageHero eyebrow="Start creating" title="Brief your" accent="Creative Director." text="Tell us what you want to make, choose where to start and share any references. You'll get a tailored project plan in under a minute." />
      <section className="mx-auto max-w-5xl px-5 py-20">
        <PlanBuilder initialStudio={initial} />
      </section>
    </>
  );
}
