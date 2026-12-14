import { createFileRoute } from "@tanstack/react-router";
import founder from "@/assets/founder.jpg.asset.json";
import { PageHero, SectionHead } from "@/components/site/ui";
import { FinalCta } from "@/components/site/FinalCta";

export const Route = createFileRoute("/about")({
  component: About,
  head: () => ({
    meta: [
      { title: "About Trinity" },
      {
        name: "description",
        content:
          "Trinity brings together business AI, creative strategy and advanced production in one connected company.",
      },
      { property: "og:title", content: "About Trinity" },
      {
        property: "og:description",
        content:
          "One connected company: business AI systems from Trinity AI and human-led creative intelligence from Trinity Ad.",
      },
      { property: "og:url", content: "/about" },
    ],
    links: [{ rel: "canonical", href: "/about" }],
  }),
});

const values = [
  [
    "Human intelligence",
    "Every meaningful solution starts with understanding the business, the customer and the outcome.",
  ],
  [
    "Creative ambition",
    "We use technology to expand what is possible, without losing taste, craft or a point of view.",
  ],
  [
    "Connected execution",
    "Brand strategy, agents, automation and creative production work from one shared understanding.",
  ],
];

function About() {
  return (
    <>
      <PageHero
        eyebrow="About Trinity"
        title="Born from creative thinking."
        accent="Built for what's next."
        text="Trinity connects two disciplines: Trinity AI builds intelligent systems and agents for businesses; Trinity Ad brings the human strategy, creative direction and storytelling that make those systems distinctive. Work with either division independently, or bring both together for a complete transformation."
        image={{ url: founder.url, alt: "Creative director portrait on set" }}
        timecode="03:45:11:02"
      />
      <section className="mx-auto grid max-w-7xl gap-16 px-5 py-24 md:grid-cols-2 md:items-center">
        <img
          src={founder.url}
          alt="Creative director portrait"
          loading="lazy"
          className="aspect-[4/5] w-full rounded-2xl border border-border object-cover grayscale"
        />
        <div>
          <SectionHead eyebrow="What we believe" title="Ordinary is" accent="the enemy." />
          <div className="mt-10 space-y-8">
            {values.map(([t, d]) => (
              <div key={t} className="border-l-2 border-primary pl-6">
                <h3 className="font-display text-3xl">{t}</h3>
                <p className="mt-2 text-muted-foreground">{d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
      <FinalCta />
    </>
  );
}
