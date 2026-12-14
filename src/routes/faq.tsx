import { createFileRoute } from "@tanstack/react-router";
import { PageHero } from "@/components/site/ui";
import { FaqList } from "@/components/site/FaqList";
import { faqs } from "@/lib/site-content";

export const Route = createFileRoute("/faq")({
  component: Faq,
  head: () => ({
    meta: [
      { title: "FAQ — Trinity" },
      {
        name: "description",
        content:
          "Answers about Trinity AI, Trinity Ad, agent subscriptions, creative production and how the two divisions work together.",
      },
      { property: "og:title", content: "FAQ — Trinity" },
      {
        property: "og:description",
        content:
          "Answers about Trinity AI, Trinity Ad, agent subscriptions, creative production and how the two divisions work together.",
      },
      { property: "og:url", content: "/faq" },
    ],
    links: [{ rel: "canonical", href: "/faq" }],
  }),
});

function Faq() {
  return (
    <>
      <PageHero
        eyebrow="FAQ"
        title="Questions,"
        accent="answered."
        text="Everything you need to know about working with Trinity AI and Trinity Ad."
      />
      <section className="mx-auto max-w-3xl px-5 py-20">
        <FaqList items={faqs} />
      </section>
    </>
  );
}
