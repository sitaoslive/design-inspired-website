import { Link } from "@tanstack/react-router";
import { ArrowUpRight, Menu, Sparkles, X } from "lucide-react";
import { useEffect, useState } from "react";

const links = [
  { to: "/ai", label: "Trinity AI" },
  { to: "/ad", label: "Trinity Ad" },
  { to: "/agents", label: "AI Agents" },
  { to: "/studios", label: "Creative Studios" },
] as const;

export function SiteHeader() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  return (
    <header className="trinity-site-header fixed inset-x-0 top-0 z-50 border-b border-white/10 bg-background/65 backdrop-blur-xl">
      <div className="mx-auto flex h-[76px] max-w-[1800px] items-center justify-between gap-5 px-5 md:px-8">
        <Link
          to="/"
          aria-label="Trinity home"
          onClick={() => setOpen(false)}
          className="group flex shrink-0 items-center gap-3"
        >
          <span className="grid size-9 place-items-center rounded-full border border-primary/60 text-primary transition group-hover:bg-primary group-hover:text-primary-foreground">
            <Sparkles className="size-4" />
          </span>
          <span className="flex flex-col leading-none">
            <span className="font-display text-[19px] tracking-[.12em]">TRINITY</span>
            <span className="mt-1 font-mono text-[9px] tracking-[.28em] text-muted-foreground">
              AI <b className="text-primary">×</b> AD
            </span>
          </span>
        </Link>

        <nav aria-label="Main navigation" className="hidden items-center gap-7 lg:flex">
          {links.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className="trinity-nav-link text-[11px] font-semibold uppercase tracking-[.16em] text-white/65 transition hover:text-white"
              activeProps={{
                className:
                  "trinity-nav-link is-active text-[11px] font-semibold uppercase tracking-[.16em] text-primary",
              }}
            >
              {item.label}
            </Link>
          ))}
          <Link
            to="/pricing"
            className="text-[11px] font-semibold uppercase tracking-[.16em] text-white/65 transition hover:text-white"
          >
            Pricing
          </Link>
        </nav>

        <div className="flex items-center gap-3">
          <Link
            to="/contact"
            className="hidden items-center gap-2 rounded-full bg-primary px-5 py-3 text-[10px] font-bold uppercase tracking-[.16em] text-primary-foreground transition hover:brightness-110 sm:inline-flex"
          >
            Let's talk <ArrowUpRight className="size-3.5" />
          </Link>
          <button
            type="button"
            aria-label={open ? "Close navigation" : "Open navigation"}
            aria-expanded={open}
            aria-controls="trinity-mobile-navigation"
            onClick={() => setOpen((value) => !value)}
            className="grid size-10 place-items-center rounded-full border border-white/15 text-foreground transition hover:border-primary hover:text-primary lg:hidden"
          >
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>
      </div>

      {open && (
        <nav
          id="trinity-mobile-navigation"
          aria-label="Mobile navigation"
          className="border-t border-white/10 bg-background/98 px-5 py-5 shadow-2xl backdrop-blur-2xl lg:hidden"
        >
          <div className="mx-auto flex max-w-[1800px] flex-col">
            {links.map((item, index) => (
              <Link
                key={item.to}
                to={item.to}
                onClick={() => setOpen(false)}
                className="flex items-center justify-between border-b border-white/10 py-4 font-display text-2xl"
              >
                <span>
                  <span className="mr-4 font-mono text-xs text-primary">0{index + 1}</span>
                  {item.label}
                </span>
                <ArrowUpRight className="size-5 text-primary" />
              </Link>
            ))}
            <Link
              to="/pricing"
              onClick={() => setOpen(false)}
              className="border-b border-white/10 py-4 font-display text-2xl"
            >
              Pricing
            </Link>
            <Link
              to="/contact"
              onClick={() => setOpen(false)}
              className="mt-5 inline-flex items-center justify-center gap-2 rounded-full bg-primary px-6 py-4 text-xs font-bold uppercase tracking-[.16em] text-primary-foreground"
            >
              Start a conversation <ArrowUpRight className="size-4" />
            </Link>
          </div>
        </nav>
      )}
    </header>
  );
}
