import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { formatPrice, plansQuery, savePlanSelection } from "@/lib/plans";
import { trackFunnelEventFn } from "@/lib/customer-projects.functions";

export const Route = createFileRoute("/auth")({
  validateSearch: z.object({ plan: z.string().optional() }),
  component: AuthPage,
  head: () => ({ meta: [{ title: "Create your account — Trinity AI" }, { name: "description", content: "Sign up to Trinity AI and save your plan." }, { property: "og:title", content: "Create your account — Trinity AI" }, { property: "og:description", content: "Sign up to Trinity AI and save your plan." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
});

function AuthPage() {
  const { plan } = Route.useSearch();
  const navigate = useNavigate();
  const plans = useQuery(plansQuery);
  const chosen = plans.data?.find((p) => p.slug === plan);
  const [mode, setMode] = useState<"signup" | "signin">("signup");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [checkEmail, setCheckEmail] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    try {
      if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: `${window.location.origin}/account`, ...(chosen ? { data: { plan: chosen.slug } } : {}) } });
        if (error) { setMsg(error.message); return; }
        void trackFunnelEventFn({
          data: {
            eventType: "signup",
            ...(data.user?.id ? { userId: data.user.id } : {}),
            ...(chosen?.slug ? { planSlug: chosen.slug } : {}),
          },
        });
        if (!data.session) { setCheckEmail(true); return; }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) { setMsg(error.message); return; }
        if (chosen) await savePlanSelection(chosen.slug);
      }
      await navigate({ to: "/account" });
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Something went wrong");
    } finally { setBusy(false); }
  }

  return (
    <section className="relative mx-auto grid min-h-[100svh] max-w-md content-center px-5 py-32">
      <div className="pointer-events-none absolute -right-40 top-1/4 size-[420px] rounded-full bg-primary/15 blur-3xl" />
      <p className="eyebrow">— {chosen ? `${chosen.name} · ${formatPrice(chosen.monthly_price_cents)} / month` : "Trinity AI"}</p>
      <h1 className="mt-4 font-display text-5xl">{mode === "signup" ? <>Create your <span className="text-primary">account.</span></> : <>Welcome <span className="text-primary">back.</span></>}</h1>
      {checkEmail ? (
        <p className="mt-8 rounded-2xl border border-primary bg-card p-6">Check your email to confirm your account. {chosen ? `Your ${chosen.name} plan is saved and ready when you sign in.` : ""}</p>
      ) : (
        <form onSubmit={(e) => void submit(e)} className="relative mt-8 space-y-4">
          <label className="block text-sm">Email<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="mt-2 w-full rounded-xl border border-border bg-card px-4 py-3 outline-hidden focus:border-primary" /></label>
          <label className="block text-sm">Password<input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} className="mt-2 w-full rounded-xl border border-border bg-card px-4 py-3 outline-hidden focus:border-primary" /></label>
          {msg && <p className="text-sm text-destructive">{msg}</p>}
          <button disabled={busy} className="w-full rounded-full bg-primary px-7 py-3.5 text-xs font-bold uppercase tracking-[0.2em] text-primary-foreground shadow-glow hover:bg-primary-glow disabled:opacity-60">{busy ? "Please wait…" : mode === "signup" ? "Sign up" : "Sign in"}</button>
          <button type="button" onClick={() => setMode(mode === "signup" ? "signin" : "signup")} className="w-full text-sm text-muted-foreground hover:text-primary">{mode === "signup" ? "Already have an account? Sign in" : "New here? Create an account"}</button>
        </form>
      )}
    </section>
  );
}
