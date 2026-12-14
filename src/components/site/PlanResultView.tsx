import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import type { ProjectPlan } from "@/lib/plan-schema";
import { studioMatchCopy } from "@/lib/site-content";
import { supabase } from "@/integrations/supabase/client";
import { createCustomerProjectFn } from "@/lib/customer-projects.functions";
import { CtaLink } from "./ui";

export function PlanResultView({ plan, onReset }: { plan: ProjectPlan; onReset: () => void }) {
  const navigate = useNavigate();
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);

  async function saveToProjects() {
    setSaving(true);
    setSaveMsg(null);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) {
        sessionStorage.setItem(
          "trinity_pending_plan",
          JSON.stringify({
            title: plan.title,
            brandName: plan.title,
            bestFitStudio: plan.bestFit.studio,
            goals: plan.summary,
            recommendedStudios: plan.recommendedStudios.map((s) => s.studio),
            planJson: {
              concept: plan.concept,
              phases: plan.phases,
              nextStep: plan.nextStep,
            },
          }),
        );
        await navigate({ to: "/auth" });
        return;
      }
      await createCustomerProjectFn({
        data: {
          title: plan.title,
          brandName: plan.title,
          bestFitStudio: plan.bestFit.studio,
          goals: plan.summary,
          recommendedStudios: plan.recommendedStudios.map((s) => s.studio),
          planJson: {
            concept: plan.concept,
            phases: plan.phases,
            nextStep: plan.nextStep,
          },
        },
        headers: { Authorization: `Bearer ${token}` },
      });
      await navigate({ to: "/account" });
    } catch (err) {
      setSaveMsg(err instanceof Error ? err.message : "Could not save project");
    } finally {
      setSaving(false);
    }
  }
  return (
    <article
      className="rounded-2xl border border-primary/60 bg-card p-8 shadow-glow md:p-12"
      aria-label="Your project plan"
    >
      <p className="eyebrow">Your tailored plan</p>
      <h2 className="mt-4 font-display text-5xl md:text-6xl">{plan.title}</h2>
      <p className="mt-5 text-lg text-muted-foreground">{plan.summary}</p>

      <section
        aria-label={studioMatchCopy.resultLabel}
        className="mt-8 rounded-2xl border border-primary/50 bg-primary/10 p-6"
      >
        <p className="eyebrow">{studioMatchCopy.resultLabel}</p>
        <h3 className="mt-3 font-display text-4xl text-primary">{plan.bestFit.studio}</h3>
        <p className="mt-3 text-muted-foreground">{plan.bestFit.explanation}</p>
      </section>

      <div className="mt-10 border-l-2 border-primary pl-6">
        <p className="eyebrow">Creative concept</p>
        <p className="mt-2">{plan.concept}</p>
      </div>

      <h3 className="mt-12 font-display text-3xl">Studios on your project</h3>
      <ul className="mt-4 grid gap-3 md:grid-cols-2">
        {plan.recommendedStudios.map((s) => (
          <li key={s.studio} className="rounded-2xl border border-border p-5">
            <p className="font-semibold text-primary">{s.studio}</p>
            <p className="mt-1 text-sm text-muted-foreground">{s.role}</p>
          </li>
        ))}
      </ul>

      <h3 className="mt-12 font-display text-3xl">Production phases</h3>
      <ol className="mt-4 space-y-6">
        {plan.phases.map((p, i) => (
          <li key={p.name} className="grid grid-cols-[auto_1fr] gap-5">
            <span className="font-display text-4xl text-primary">0{i + 1}</span>
            <div>
              <p className="text-lg font-semibold">{p.name}</p>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                {p.deliverables.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
            </div>
          </li>
        ))}
      </ol>

      {plan.referenceInsights.length > 0 && (
        <>
          <h3 className="mt-12 font-display text-3xl">From your references</h3>
          <ul className="mt-4 list-disc space-y-2 pl-5 text-muted-foreground">
            {plan.referenceInsights.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </>
      )}

      <div className="mt-12 rounded-xl bg-secondary p-6">
        <p className="eyebrow">Next step</p>
        <p className="mt-2">{plan.nextStep}</p>
      </div>
      {saveMsg && <p className="mt-4 text-sm text-destructive">{saveMsg}</p>}
      <div className="mt-8 flex flex-wrap gap-3">
        <button
          type="button"
          disabled={saving}
          onClick={() => void saveToProjects()}
          className="rounded-full bg-primary px-7 py-3.5 text-xs font-bold uppercase tracking-[0.2em] text-primary-foreground shadow-glow hover:bg-primary-glow disabled:opacity-60"
        >
          {saving ? "Saving…" : "Save to My Projects"}
        </button>
        <CtaLink to="/pricing" variant="ghost">
          Choose a plan
        </CtaLink>
        <button
          onClick={onReset}
          className="rounded-full border border-border px-7 py-3.5 text-xs font-bold uppercase tracking-[0.2em] hover:border-primary hover:text-primary"
        >
          Start another plan
        </button>
      </div>
    </article>
  );
}
