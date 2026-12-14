import { CtaLink } from "@/components/site/ui";

export function FinalCta() {
  return (
    <section className="relative overflow-hidden py-32 text-center">
      <div className="pointer-events-none absolute left-1/2 top-1/2 size-[600px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary/20 blur-3xl" />
      <div className="relative mx-auto max-w-4xl px-5">
        <h2 className="font-display text-6xl md:text-8xl">
          Make the next move.
          <br />
          <span className="text-primary">Build what's next.</span>
        </h2>
        <div className="mt-10 flex justify-center">
          <CtaLink to="/contact">Start a conversation</CtaLink>
        </div>
      </div>
    </section>
  );
}
