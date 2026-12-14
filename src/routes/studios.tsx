import { createFileRoute } from "@tanstack/react-router";
import director from "@/assets/director.jpg.asset.json";
import { PageHero } from "@/components/site/ui";
import { FinalCta } from "@/components/site/FinalCta";
import { studios } from "@/lib/site-content";

export const Route = createFileRoute("/studios")({
  component: Studios,
  head: () => ({
    meta: [
      { title: "Creative Studios — Trinity" },
      {
        name: "description",
        content:
          "Eight AI creative studios for cinema, images, websites, campaigns, social, sound and 3D.",
      },
      { property: "og:title", content: "Creative Studios — Trinity" },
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
        eyebrow="Creative production studios"
        title="Every discipline."
        accent="One studio floor."
        text="Each studio is a specialist. Together they work like a full agency, briefed by the AI Creative Director and guided by your Trinity DNA."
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
