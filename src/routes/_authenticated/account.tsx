import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CtaLink } from "@/components/site/ui";
import { supabase } from "@/integrations/supabase/client";
import { formatPrice, mySelectionQuery, plansQuery, savePlanSelection } from "@/lib/plans";

export const Route = createFileRoute("/_authenticated/account")({
  component: Account,
  head: () => ({ meta: [{ title: "Your plan — Trinity AI" }, { name: "robots", content: "noindex" }] }),
});

function Account() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const plans = useQuery(plansQuery);
  const mine = useQuery(mySelectionQuery);
  const save = useMutation({ mutationFn: savePlanSelection, onSuccess: () => qc.invalidateQueries({ queryKey: ["plan-selection"] }) });
  async function signOut() {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    await navigate({ to: "/auth", replace: true });
  }
  const current = plans.data?.find((p) => p.slug === mine.data?.plan_slug);
  return (
    <section className="mx-auto max-w-5xl px-5 pb-28 pt-36">
      <p className="eyebrow">— Your account</p>
      <h1 className="mt-4 font-display text-5xl md:text-7xl">{current ? <>You're on <span className="text-primary">{current.name}.</span></> : "Pick your plan."}</h1>
      {current && <p className="mt-4 text-muted-foreground">{formatPrice(current.monthly_price_cents)} / month · saved to your account</p>}
      <div className="mt-12 grid gap-4 md:grid-cols-3">
        {plans.data?.map((p) => {
          const active = p.slug === mine.data?.plan_slug;
          return (
            <button key={p.slug} type="button" disabled={save.isPending || active} onClick={() => save.mutate(p.slug)} className={`rounded-2xl border bg-card p-6 text-left transition ${active ? "border-primary shadow-glow" : "border-border hover:border-primary"}`}>
              <p className="eyebrow">{active ? "Current plan" : "Switch"}</p>
              <p className="mt-3 font-display text-3xl">{p.name}</p>
              <p className="mt-2 font-display text-2xl text-primary">{formatPrice(p.monthly_price_cents)}<span className="ml-1 font-sans text-sm text-muted-foreground">/ mo</span></p>
            </button>
          );
        })}
      </div>
      {save.isError && <p className="mt-4 text-sm text-destructive">{save.error.message}</p>}
      <div className="mt-12 flex flex-wrap gap-3">
        <CtaLink to="/start">Start your project</CtaLink>
        <button type="button" onClick={() => void signOut()} className="rounded-full border border-border px-7 py-3.5 text-xs font-bold uppercase tracking-[0.2em] hover:border-primary">Sign out</button>
        <Link to="/pricing" className="self-center text-sm text-muted-foreground hover:text-primary">Compare plans</Link>
      </div>
    </section>
  );
}
