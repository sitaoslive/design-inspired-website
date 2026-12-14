import { createFileRoute } from "@tanstack/react-router";
import { PageHero } from "@/components/site/ui";

export const Route = createFileRoute("/terms")({
  component: Legal,
  head: () => ({
    meta: [
      { title: "Terms of Service — Trinity AI" },
      {
        name: "description",
        content: "The terms that apply when you use Trinity AI, a product of Trinity AD.",
      },
      { property: "og:title", content: "Terms of Service — Trinity AI" },
      {
        property: "og:description",
        content: "The terms that apply when you use Trinity AI, a product of Trinity AD.",
      },
      { property: "og:url", content: "/terms" },
    ],
    links: [{ rel: "canonical", href: "/terms" }],
  }),
});

const sections = [
  [
    "Using Trinity AI",
    "By creating an account you agree to use the platform lawfully and to respect the rights of others in the content you create.",
  ],
  [
    "Your content",
    "You keep ownership of the briefs you provide and the assets produced for your organisation.",
  ],
  [
    "Subscriptions and credits",
    "Plans renew automatically each billing period until cancelled. Credits are consumed as you generate assets.",
  ],
  [
    "Acceptable use",
    "You may not use Trinity AI to create unlawful, deceptive or infringing content.",
  ],
  [
    "Changes",
    "We may update these terms and will tell you about material changes before they take effect.",
  ],
];

function Legal() {
  return (
    <>
      <PageHero
        eyebrow="Legal"
        title="Terms of Service"
        text="The terms that apply when you use Trinity AI, a product of Trinity AD."
      />
      <section className="mx-auto max-w-3xl space-y-10 px-5 py-20">
        {sections.map(([t, d]) => (
          <div key={t}>
            <h2 className="font-display text-3xl">{t}</h2>
            <p className="mt-3 leading-relaxed text-muted-foreground">{d}</p>
          </div>
        ))}
      </section>
    </>
  );
}
