import { createFileRoute } from "@tanstack/react-router";
import founder from "@/assets/founder.jpg.asset.json";
import { PageHero, SectionHead } from "@/components/site/ui";
import { FinalCta } from "@/components/site/FinalCta";

export const Route = createFileRoute("/about")({
  component: About,
  head: () => ({
    meta: [
      { title: "About — Trinity AI" },
      {
        name: "description",
        content:
          "Trinity AI is built by Trinity AD, combining a world-class creative agency with advanced AI production.",
      },
      { property: "og:title", content: "About — Trinity AI" },
      {
        property: "og:description",
        content:
          "Trinity AI is built by Trinity AD, combining a world-class creative agency with advanced AI production.",
      },
      { property: "og:url", content: "/about" },
    ],
    links: [{ rel: "canonical", href: "/about" }],
  }),
});

const values = [
  ["Agency thinking", "Every output starts with strategy, not a prompt."],
  ["Cinematic craft", "We hold AI work to the standard of real productions."],
  ["Your brand, always", "Trinity DNA keeps every asset unmistakably yours."],
];

function About() {
  return (
    <>
      <PageHero
        eyebrow="About Trinity"
        title="Born in an agency."
        accent="Built for everyone."
        text="Trinity AI comes from Trinity AD, a creative agency that tells stories for brands. We built the platform we wanted for ourselves, then opened it to the world."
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
