import { Link, type LinkProps } from "@tanstack/react-router";

type To = NonNullable<LinkProps["to"]>;
import { ArrowRight } from "lucide-react";
import type { ReactNode } from "react";

export function CtaLink({ to, children, variant = "primary" }: { to: To; children: ReactNode; variant?: "primary" | "ghost" }) {
  const base = "group inline-flex items-center gap-2 rounded-full px-7 py-3.5 text-xs font-bold uppercase tracking-[0.2em] transition";
  const style = variant === "primary" ? "bg-primary text-primary-foreground shadow-glow hover:bg-primary-glow" : "border border-border text-foreground hover:border-primary hover:text-primary";
  return (
    <Link to={to} className={`${base} ${style}`}>
      {children}
      <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
    </Link>
  );
}

export function SectionHead({ eyebrow, title, accent, text }: { eyebrow: string; title: string; accent?: string | undefined; text?: string | undefined }) {
  return (
    <div className="max-w-3xl">
      <p className="eyebrow">— {eyebrow}</p>
      <h2 className="mt-4 font-display text-5xl md:text-7xl">
        {title} {accent && <span className="text-primary">{accent}</span>}
      </h2>
      {text && <p className="mt-5 text-lg text-muted-foreground">{text}</p>}
    </div>
  );
}

export function PageHero({ eyebrow, title, accent, text }: { eyebrow: string; title: string; accent?: string | undefined; text: string }) {
  return (
    <section className="relative overflow-hidden border-b border-border pt-36 pb-20">
      <div className="pointer-events-none absolute -top-40 right-0 size-[500px] rounded-full bg-primary/15 blur-3xl" />
      <div className="relative mx-auto max-w-7xl px-5">
        <SectionHead eyebrow={eyebrow} title={title} accent={accent} text={text} />
      </div>
    </section>
  );
}
