import { createFileRoute } from "@tanstack/react-router";
import { PageHero } from "@/components/site/ui";
import { FaqList } from "@/components/site/FaqList";
import { faqs } from "@/lib/site-content";

export const Route = createFileRoute("/faq")({
  component: Faq,
  head: () => ({
    meta: [
      { title: "FAQ — Trinity AI" },
      {
        name: "description",
        content:
          "Answers to common questions about Trinity AI, Trinity DNA, ownership and pricing.",
      },
      { property: "og:title", content: "FAQ — Trinity AI" },
      {
        property: "og:description",
        content:
          "Answers to common questions about Trinity AI, Trinity DNA, ownership and pricing.",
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
        text="Everything you need to know about creating with Trinity AI."
      />
      <section className="mx-auto max-w-3xl px-5 py-20">
        <FaqList items={faqs} />
      </section>
    </>
  );
}
