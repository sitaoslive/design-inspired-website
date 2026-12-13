import { createFileRoute } from "@tanstack/react-router";
import sound from "@/assets/sound.jpg.asset.json";
import { CtaLink, PageHero } from "@/components/site/ui";

export const Route = createFileRoute("/contact")({
  component: Contact,
  head: () => ({ meta: [{ title: "Contact — Trinity AI" }, { name: "description", content: "Talk to Trinity AI about plans, enterprise productions and agency partnerships." }, { property: "og:title", content: "Contact — Trinity AI" }, { property: "og:description", content: "Talk to Trinity AI about plans, enterprise productions and agency partnerships." }, { property: "og:url", content: "/contact" }], links: [{ rel: "canonical", href: "/contact" }] }),
});

const topics = [
  ["Start creating", "Tell us about your brand and we'll set up your Trinity workspace."],
  ["Enterprise", "Custom models, integrations, team roles and security reviews."],
  ["Agency productions", "Work directly with the Trinity AD creative team."],
];

function Contact() {
  return (
    <>
      <PageHero
        eyebrow="Contact"
        title="Let's make something"
        accent="impossible to ignore."
        text="Accounts are opening soon. Choose what you'd like to talk about and our team will get you started."
        image={{ url: sound.url, alt: "Trinity sound and creative studio" }}
        timecode="04:20:00:18"
      />
      <section className="mx-auto grid max-w-7xl gap-4 px-5 py-20 md:grid-cols-3">
        {topics.map(([t, d]) => (
          <article key={t} className="rounded-2xl border border-border bg-card p-8">
            <h2 className="font-display text-4xl">{t}</h2>
            <p className="mt-3 text-muted-foreground">{d}</p>
          </article>
        ))}
      </section>
      <section className="mx-auto max-w-7xl px-5 pb-28"><CtaLink to="/pricing" variant="ghost">Compare plans</CtaLink></section>
    </>
  );
}
