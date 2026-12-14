import { createFileRoute } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import sound from "@/assets/sound.jpg.asset.json";
import { CtaLink, PageHero } from "@/components/site/ui";
import { captureCampaignLabels } from "@/lib/campaign-attribution.client";
import { submitSupportInquiryFn } from "@/lib/studios.functions";

export const Route = createFileRoute("/contact")({
  component: Contact,
  head: () => ({
    meta: [
      { title: "Contact Trinity" },
      {
        name: "description",
        content:
          "Talk to Trinity about AI agents, business automation, brand strategy, advertising and digital experiences.",
      },
      { property: "og:title", content: "Contact Trinity" },
      {
        property: "og:description",
        content:
          "Talk to Trinity about AI agents, business automation, brand strategy, advertising and digital experiences.",
      },
      { property: "og:url", content: "/contact" },
    ],
    links: [{ rel: "canonical", href: "/contact" }],
  }),
});

const topics = [
  [
    "AI agents & automation",
    "Design a business-specific agent, subscription or connected workflow.",
  ],
  ["Branding & advertising", "Reinvent your brand, product story or campaign with Trinity Ad."],
  [
    "Websites & digital experiences",
    "Create a cinematic website or a complete digital customer journey.",
  ],
  [
    "Enterprise & partnerships",
    "Discuss multi-agent systems, integrations, team access and custom delivery.",
  ],
];

function Contact() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [topic, setTopic] = useState("AI agents & automation");
  const [message, setMessage] = useState("");
  const [sent, setSent] = useState(false);
  const [requestId, setRequestId] = useState<string | null>(null);

  const submitMut = useMutation({
    mutationFn: (id: string) =>
      submitSupportInquiryFn({
        data: {
          name,
          email,
          topic,
          message,
          requestId: id,
          attribution: cleanAttribution(
            Object.fromEntries(new URLSearchParams(window.location.search)),
          ),
        },
      }),
    onSuccess: () => {
      setSent(true);
      setName("");
      setEmail("");
      setMessage("");
    },
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const id = requestId ?? crypto.randomUUID();
    setRequestId(id);
    submitMut.mutate(id);
  }

  return (
    <>
      <PageHero
        eyebrow="Contact"
        title="Let's make something"
        accent="impossible to ignore."
        text="Tell us which business outcome you want to create. We'll route your enquiry to the right Trinity team."
        image={{ url: sound.url, alt: "Trinity sound and creative studio" }}
        timecode="04:20:00:18"
      />
      <section className="mx-auto grid max-w-7xl gap-4 px-5 py-20 md:grid-cols-4">
        {topics.map(([t, d]) => (
          <article key={t} className="rounded-2xl border border-border bg-card p-8">
            <h2 className="font-display text-4xl">{t}</h2>
            <p className="mt-3 text-muted-foreground">{d}</p>
          </article>
        ))}
      </section>
      <section className="mx-auto max-w-3xl px-5 pb-20">
        {sent ? (
          <div className="rounded-2xl border border-primary bg-card p-8 text-center">
            <p className="font-display text-3xl text-primary">Inquiry received.</p>
            <p className="mt-2 text-sm text-muted-foreground">
              Your enquiry has been saved for our team to review.
            </p>
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="rounded-2xl border border-border bg-card p-8 space-y-4"
          >
            <p className="eyebrow">— Send a message</p>
            <div className="grid gap-4 md:grid-cols-2">
              <input
                required
                placeholder="Your name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="rounded-xl border border-border bg-background px-4 py-3 text-sm"
              />
              <input
                required
                type="email"
                placeholder="Work email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="rounded-xl border border-border bg-background px-4 py-3 text-sm"
              />
            </div>
            <select
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              className="w-full rounded-xl border border-border bg-background px-4 py-3 text-sm"
            >
              {topics.map(([t]) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <textarea
              required
              rows={5}
              placeholder="Tell us about your business, what you want to improve and the outcome you're aiming for…"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full rounded-xl border border-border bg-background px-4 py-3 text-sm"
            />
            {submitMut.isError && (
              <p className="text-sm text-destructive">{submitMut.error.message}</p>
            )}
            <button
              type="submit"
              disabled={submitMut.isPending}
              className="rounded-full bg-primary px-7 py-3.5 text-xs font-bold uppercase tracking-[0.2em] text-primary-foreground shadow-glow hover:bg-primary-glow"
            >
              {submitMut.isPending ? "Sending…" : "Send Inquiry"}
            </button>
          </form>
        )}
      </section>
      <section className="mx-auto max-w-7xl px-5 pb-28">
        <CtaLink to="/pricing" variant="ghost">
          Compare plans
        </CtaLink>
      </section>
    </>
  );
}
