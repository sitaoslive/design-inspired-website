import { createFileRoute } from "@tanstack/react-router";
import car from "@/assets/car.jpg.asset.json";
import { PageHero } from "@/components/site/ui";
import { FinalCta } from "@/components/site/FinalCta";
import { industries } from "@/lib/site-content";

export const Route = createFileRoute("/industries")({
  component: Industries,
  head: () => ({
    meta: [
      { title: "Industries — Trinity" },
      {
        name: "description",
        content:
          "Brand strategy, creative production and intelligent business systems for product, service and technology companies.",
      },
      { property: "og:title", content: "Industries — Trinity" },
      {
        property: "og:description",
        content:
          "Industry-specific brand strategy, creative production and business AI for product, service and technology companies.",
      },
      { property: "og:url", content: "/industries" },
    ],
    links: [{ rel: "canonical", href: "/industries" }],
  }),
});

function Industries() {
  return (
    <>
      <PageHero
        eyebrow="Industry intelligence"
        title="Your market."
        accent="Mastered."
        text="We connect category understanding, brand strategy, creative production and business-specific AI around the needs of your market."
        image={{ url: car.url, alt: "Cinematic automotive production frame" }}
        timecode="02:08:19:14"
      />
      <section className="mx-auto grid max-w-7xl gap-4 px-5 py-20 md:grid-cols-2">
        {industries.map((ind, i) => (
          <article
            key={ind.name}
            className="rounded-2xl border border-border bg-card p-10 transition hover:border-primary"
          >
            <span className="eyebrow">0{i + 1}</span>
            <h2 className="mt-6 font-display text-5xl">{ind.name}</h2>
            <p className="mt-4 text-muted-foreground">{ind.text}</p>
          </article>
        ))}
      </section>
      <FinalCta />
    </>
  );
}
