import { createFileRoute } from "@tanstack/react-router";
import director from "@/assets/director.jpg.asset.json";
import { PageHero } from "@/components/site/ui";
import { FinalCta } from "@/components/site/FinalCta";
import { studios } from "@/lib/site-content";

export const Route = createFileRoute("/studios")({
  component: Studios,
  head: () => ({
    meta: [
      { title: "AI Workforce — Trinity AI" },
      {
        name: "description",
        content:
          "A coordinated AI workforce that manages business priorities and calls specialist capabilities only when they are needed.",
      },
      { property: "og:title", content: "AI Studios — Trinity AI" },
      {
        property: "og:description",
        content:
          "Eight AI creative studios for cinema, images, websites, campaigns, social, sound and 3D.",
      },
      { property: "og:url", content: "/studios" },
    ],
    links: [{ rel: "canonical", href: "/studios" }],
  }),
});

function Studios() {
  return (
    <>
      <PageHero
        eyebrow="The AI workforce"
        title="One intelligence."
        accent="Many capabilities."
        text="MUSE is the only assistant customers need to talk to. Behind the scenes, NEXUS coordinates specialist business agents and production capabilities according to the objective, permissions and verified integrations."
        image={{ url: director.url, alt: "AI Creative Director studio floor" }}
        timecode="01:12:04:08"
      />
      <section className="mx-auto max-w-7xl px-5 py-20">
        <div className="divide-y divide-border border-y border-border">
          {studios.map((s, i) => (
            <article
              key={s.name}
              className="group grid gap-4 py-10 md:grid-cols-[120px_1fr_1.2fr] md:items-baseline"
            >
              <span className="font-display text-5xl text-primary">0{i + 1}</span>
              <h2 className="font-display text-4xl transition-colors group-hover:text-primary md:text-5xl">
                {s.name}
              </h2>
              <div>
                <p className="eyebrow">{s.tag}</p>
                <p className="mt-2 text-muted-foreground">{s.text}</p>
              </div>
            </article>
          ))}
        </div>
      </section>
      <FinalCta />
    </>
  );
}
