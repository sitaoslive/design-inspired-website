import { createFileRoute } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import sound from "@/assets/sound.jpg.asset.json";
import { CtaLink, PageHero } from "@/components/site/ui";
import { submitSupportInquiryFn } from "@/lib/studios.functions";

export const Route = createFileRoute("/contact")({
  component: Contact,
  head: () => ({
    meta: [
      { title: "Contact — Trinity AI" },
      {
        name: "description",
        content: "Talk to Trinity AI about plans, enterprise productions and agency partnerships.",
      },
      { property: "og:title", content: "Contact — Trinity AI" },
      {
        property: "og:description",
        content: "Talk to Trinity AI about plans, enterprise productions and agency partnerships.",
      },
      { property: "og:url", content: "/contact" },
    ],
    links: [{ rel: "canonical", href: "/contact" }],
  }),
});

const topics = [
  ["Start creating", "Tell us about your brand and we'll set up your Trinity workspace."],
  ["Enterprise", "Custom models, integrations, team roles and security reviews."],
  ["Agency productions", "Work directly with the Trinity AD creative team."],
];

function Contact() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [topic, setTopic] = useState("Start creating");
  const [message, setMessage] = useState("");
  const [sent, setSent] = useState(false);

  const submitMut = useMutation({
    mutationFn: () => submitSupportInquiryFn({ data: { name, email, topic, message } }),
    onSuccess: () => {
      setSent(true);
      setName("");
      setEmail("");
      setMessage("");
    },
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    submitMut.mutate();
  }

  return (
    <>
      <PageHero
        eyebrow="Contact"
        title="Let's make something"
        accent="impossible to ignore."
        text="Choose what you'd like to talk about and our team will get you started."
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
            <p className="mt-2 text-sm text-muted-foreground">Our team will reply shortly.</p>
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
              placeholder="Tell us about your project, timeline, or enterprise requirements…"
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
