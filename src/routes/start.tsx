import { createFileRoute } from "@tanstack/react-router";
import { useEffect } from "react";
import { z } from "zod";
import { PageHero } from "@/components/site/ui";
import { PlanBuilder } from "@/components/site/PlanBuilder";
import { AUTO_STUDIO, studioNames } from "@/lib/plan-schema";
import { studioMatchCopy } from "@/lib/site-content";
import { trackFunnelEventFn } from "@/lib/customer-projects.functions";

export const Route = createFileRoute("/start")({
  validateSearch: z.object({ studio: z.string().optional() }),
  component: Start,
  head: () => ({
    meta: [
      { title: "Start your project — Trinity AI" },
      { name: "description", content: studioMatchCopy.description },
      { property: "og:title", content: "Start your project — Trinity AI" },
      {
        property: "og:description",
        content: "Get a tailored AI creative project plan in under a minute.",
      },
      { property: "og:url", content: "/start" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [{ rel: "canonical", href: "/start" }],
  }),
});

function Start() {
  const { studio } = Route.useSearch();
  const initial = studio && studioNames.includes(studio) ? studio : AUTO_STUDIO;
  useEffect(() => {
    void trackFunnelEventFn({ data: { eventType: "planner_visit" } });
  }, []);
  return (
    <>
      <PageHero
        eyebrow="Start creating"
        title="Brief your"
        accent="Creative Director."
        text={studioMatchCopy.introduction}
      />
      <section className="mx-auto max-w-5xl px-5 py-20">
        <PlanBuilder initialStudio={initial} />
      </section>
    </>
  );
}
