import { createFileRoute } from "@tanstack/react-router";
import { PageHero } from "@/components/site/ui";

export const Route = createFileRoute("/privacy")({
  component: Legal,
  head: () => ({
    meta: [
      { title: "Privacy Policy — Trinity AI" },
      {
        name: "description",
        content: "How Trinity AI collects, uses and protects your information.",
      },
      { property: "og:title", content: "Privacy Policy — Trinity AI" },
      {
        property: "og:description",
        content: "How Trinity AI collects, uses and protects your information.",
      },
      { property: "og:url", content: "/privacy" },
    ],
    links: [{ rel: "canonical", href: "/privacy" }],
  }),
});

const sections = [
  [
    "What we collect",
    "Account details, your Trinity DNA brand profile, the briefs you submit and the assets you create.",
  ],
  [
    "How we use it",
    "To run the platform, produce your assets, provide support and improve our services.",
  ],
  [
    "Data isolation",
    "Each organisation’s data is kept separate. Other customers can never see your projects or brand.",
  ],
  [
    "Your choices",
    "You can access, export or delete your data at any time from your account settings or by contacting us.",
  ],
  [
    "Security",
    "We protect your information with access controls and encryption in transit and at rest.",
  ],
];

function Legal() {
  return (
    <>
      <PageHero
        eyebrow="Legal"
        title="Privacy Policy"
        text="How Trinity AI collects, uses and protects your information."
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
