import { Link } from "@tanstack/react-router";
import { Menu, Sparkle, X } from "lucide-react";
import { useState } from "react";
import { navLinks } from "@/lib/site-content";

export function SiteHeader() {
  const [open, setOpen] = useState(false);
  return (
    <header className="fixed inset-x-0 top-0 z-50 bg-linear-to-b from-background/90 to-transparent backdrop-blur-[2px]">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-5">
        <Link to="/" className="flex items-center gap-2" onClick={() => setOpen(false)}>
          <Sparkle className="size-6 text-primary" />
          <span className="font-logo text-3xl">Trinity AI</span>
        </Link>
        <nav className="hidden items-center gap-8 md:flex" aria-label="Main">
          {navLinks.map((l) => (
            <Link
              key={l.to}
              to={l.to}
              className="text-sm text-muted-foreground transition-colors hover:text-foreground"
              activeProps={{ className: "text-primary" }}
            >
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-3">
          <Link
            to="/start"
            className="hidden rounded-full bg-primary px-5 py-2.5 text-xs font-bold uppercase tracking-widest text-primary-foreground transition hover:bg-primary-glow sm:inline-flex"
          >
            Start creating
          </Link>
          <button
            className="md:hidden"
            aria-label={open ? "Close menu" : "Open menu"}
            onClick={() => setOpen((v) => !v)}
          >
            {open ? <X className="size-6" /> : <Menu className="size-6" />}
          </button>
        </div>
      </div>
      {open && (
        <nav
          className="mt-2 border-t border-border bg-background px-5 py-4 md:hidden"
          aria-label="Mobile"
        >
          {[
            ...navLinks,
            { to: "/start", label: "Start creating" } as const,
            { to: "/contact", label: "Contact" } as const,
          ].map((l) => (
            <Link
              key={l.to}
              to={l.to}
              onClick={() => setOpen(false)}
              className="block py-3 font-display text-2xl"
            >
              {l.label}
            </Link>
          ))}
        </nav>
      )}
    </header>
  );
}
