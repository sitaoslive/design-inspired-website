import { Link } from "@tanstack/react-router";
import { ShieldCheck } from "lucide-react";
import type { getBusinessAssistantAccessFn } from "@/lib/business-assistant-access.functions";

type Access = Awaited<ReturnType<typeof getBusinessAssistantAccessFn>>;

export function BusinessAssistantAccessCard({ access }: { access: Access | undefined }) {
  const active = access?.enabled === true && access.status === "active";
  return (
    <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-card p-5">
      <div className="flex items-start gap-3">
        <ShieldCheck className="mt-1 size-5 shrink-0 text-primary" />
        <div>
          <p className="eyebrow">MUSE access</p>
          <h2 className="mt-1 font-display text-xl">
            {active ? "Your intelligence is ready." : "Your business is ready for the next step."}
          </h2>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            {!access
              ? "Access could not be verified. Refresh your workspace to try again."
              : !access.enabled
                ? "Assistant execution is currently paused. Your saved business information is available."
                : active
                  ? `${access.remaining} of ${access.monthlyLimit} requests remaining this UTC calendar month. Each model request attempt uses one allowance unit.`
                  : access.status === "exhausted"
                    ? "Your monthly allowance is exhausted. Contact Trinity to adjust your access."
                    : "Ask Trinity to activate your business assistant. No payment is taken here."}
          </p>
        </div>
      </div>
      {!active && (
        <Link
          to="/contact"
          className="rounded-full border border-primary px-5 py-2 text-xs font-semibold text-primary"
        >
          Request access
        </Link>
      )}
    </section>
  );
}
