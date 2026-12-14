import { Link, type LinkProps } from "@tanstack/react-router";

type To = NonNullable<LinkProps["to"]>;

export function SiteFooter() {
  return (
    <footer className="border-t border-border bg-secondary">
      <div className="mx-auto grid max-w-7xl gap-10 px-5 py-16 md:grid-cols-[2fr_1fr_1fr_1fr]">
        <div>
          <p className="font-logo text-5xl">
            Trinity <span className="text-primary">AI</span>
          </p>
          <p className="mt-4 max-w-sm text-sm text-muted-foreground">
            Your imagination. Our intelligence. Limitless possibilities. A Trinity AD company.
          </p>
        </div>
        <FooterCol
          title="Platform"
          links={[
            ["/studios", "AI Studios"],
            ["/industries", "Industries"],
            ["/pricing", "Pricing"],
          ]}
        />
        <FooterCol
          title="Company"
          links={[
            ["/about", "About"],
            ["/contact", "Contact"],
            ["/faq", "FAQ"],
          ]}
        />
        <FooterCol
          title="Legal"
          links={[
            ["/terms", "Terms"],
            ["/privacy", "Privacy"],
          ]}
        />
      </div>
      <div className="border-t border-border py-6 text-center text-xs text-muted-foreground">
        © 2026 Trinity AD. All rights reserved.
      </div>
    </footer>
  );
}

function FooterCol({ title, links }: { title: string; links: [To, string][] }) {
  return (
    <div>
      <p className="eyebrow">{title}</p>
      <ul className="mt-4 space-y-2">
        {links.map(([to, label]) => (
          <li key={to}>
            <Link to={to} className="text-sm text-muted-foreground hover:text-foreground">
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
