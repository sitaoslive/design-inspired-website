import { Link, type LinkProps } from "@tanstack/react-router";
import { ArrowUpRight, Sparkles } from "lucide-react";

type To = NonNullable<LinkProps["to"]>;

export function SiteFooter() {
  return (
    <footer className="border-t border-white/10 bg-background">
      <div className="mx-auto grid max-w-7xl gap-12 px-5 py-16 md:grid-cols-[1.6fr_1fr_1fr_1fr] md:py-20">
        <div>
          <Link to="/" className="inline-flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-full border border-primary/60 text-primary">
              <Sparkles className="size-4" />
            </span>
            <span className="font-display text-3xl tracking-[.12em]">TRINITY</span>
          </Link>
          <p className="mt-6 max-w-sm text-sm leading-7 text-white/50">
            Intelligence that works. Creativity that moves people. One connected company built
            around strategy, technology and extraordinary execution.
          </p>
          <p className="mt-8 font-mono text-[10px] uppercase tracking-[.22em] text-white/35">
            AI <span className="text-primary">×</span> AD / EST. FOR WHAT'S NEXT
          </p>
        </div>
        <FooterCol
          title="Explore"
          links={[
            ["/ai", "Trinity AI"],
            ["/ad", "Trinity Ad"],
            ["/agents", "AI Agents"],
            ["/studios", "Creative Studios"],
            ["/create", "AI Production Platform"],
          ]}
        />
        <FooterCol
          title="Work with us"
          links={[
            ["/contact", "Start a project"],
            ["/pricing", "Subscriptions & pricing"],
            ["/start", "Brief the Creative Director"],
            ["/about", "About Trinity"],
          ]}
        />
        <FooterCol
          title="Company"
          links={[
            ["/faq", "FAQ"],
            ["/terms", "Terms"],
            ["/privacy", "Privacy"],
          ]}
        />
      </div>
      <div className="border-t border-white/10 px-5 py-6">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 text-[10px] uppercase tracking-[.15em] text-white/35">
          <span>© 2026 Trinity. All rights reserved.</span>
          <Link
            to="/contact"
            className="inline-flex items-center gap-2 transition hover:text-primary"
          >
            Build what's next <ArrowUpRight className="size-3.5" />
          </Link>
        </div>
      </div>
    </footer>
  );
}

function FooterCol({ title, links }: { title: string; links: [To, string][] }) {
  return (
    <div>
      <p className="eyebrow">{title}</p>
      <ul className="mt-5 space-y-3">
        {links.map(([to, label]) => (
          <li key={to}>
            <Link to={to} className="text-sm text-white/50 transition hover:text-white">
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
