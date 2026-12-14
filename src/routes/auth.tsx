import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { formatPrice, plansQuery, savePlanSelection } from "@/lib/plans";
import { trackFunnelEventFn } from "@/lib/customer-projects.functions";

export const Route = createFileRoute("/auth")({
  validateSearch: z.object({ plan: z.string().optional(), view: z.enum(["business"]).optional() }),
  component: AuthPage,
  head: () => ({
    meta: [
      { title: "Create your account — Trinity AI" },
      { name: "description", content: "Sign up to Trinity AI and save your plan." },
      { property: "og:title", content: "Create your account — Trinity AI" },
      { property: "og:description", content: "Sign up to Trinity AI and save your plan." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

function AuthPage() {
  const { plan, view } = Route.useSearch();
  const accountPath = view === "business" ? "/account?view=business" : "/account";
  const navigate = useNavigate();
  const plans = useQuery(plansQuery);
  const chosen = plans.data?.find((item) => item.slug === plan);
  const [mode, setMode] = useState<"signup" | "signin">("signup");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [checkEmail, setCheckEmail] = useState(false);
  const [resetMode, setResetMode] = useState(false);
  const [resetRequested, setResetRequested] = useState(false);
  const [magicLinkSent, setMagicLinkSent] = useState(false);

  useEffect(() => {
    if (window.location.hash.includes("type=recovery")) setResetMode(true);
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setResetMode(true);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      if (resetMode) {
        const { error } = await supabase.auth.updateUser({ password: newPassword });
        if (error) throw error;
        setMsg("Your password has been updated.");
        setResetMode(false);
        setNewPassword("");
        await navigate({ to: "/account", search: { view } });
        return;
      }

      if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}${accountPath}`,
            ...(chosen ? { data: { plan: chosen.slug } } : {}),
          },
        });
        if (error) throw error;
        void trackFunnelEventFn({
          data: {
            eventType: "signup",
            ...(data.user?.id ? { userId: data.user.id } : {}),
            ...(chosen?.slug ? { planSlug: chosen.slug } : {}),
          },
        });
        if (!data.session) {
          setCheckEmail(true);
          return;
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        if (chosen) await savePlanSelection(chosen.slug);
      }
      await navigate({ to: "/account", search: { view } });
    } catch (cause) {
      setMsg(cause instanceof Error ? cause.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  async function requestPasswordReset() {
    setBusy(true);
    setMsg(null);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/auth`,
      });
      if (error) throw error;
      setResetRequested(true);
    } catch (cause) {
      setMsg(cause instanceof Error ? cause.message : "Could not send the password reset email.");
    } finally {
      setBusy(false);
    }
  }

  async function sendMagicLink() {
    setBusy(true);
    setMsg(null);
    try {
      const { error } = await supabase.auth.signInWithOtp({
        email,
        options: {
          emailRedirectTo: `${window.location.origin}${accountPath}`,
          shouldCreateUser: false,
        },
      });
      if (error) throw error;
      setMagicLinkSent(true);
    } catch (cause) {
      setMsg(cause instanceof Error ? cause.message : "Could not send the sign-in link.");
    } finally {
      setBusy(false);
    }
  }

  const successMessage = checkEmail
    ? "Check your email to confirm your account."
    : resetRequested
      ? "If an account exists for that email, a password reset link is on its way."
      : magicLinkSent
        ? "If an account exists for that email, a secure sign-in link is on its way."
        : null;

  return (
    <section className="relative mx-auto grid min-h-[100svh] max-w-md content-center px-5 py-32">
      <div className="pointer-events-none absolute -right-40 top-1/4 size-[420px] rounded-full bg-primary/15 blur-3xl" />
      <p className="eyebrow">
        —{" "}
        {chosen
          ? `${chosen.name} · ${formatPrice(chosen.monthly_price_cents)} / month`
          : "Trinity AI"}
      </p>
      <h1 className="mt-4 font-display text-5xl">
        {resetMode ? (
          <>
            Choose a new <span className="text-primary">password.</span>
          </>
        ) : mode === "signup" ? (
          <>
            Create your <span className="text-primary">account.</span>
          </>
        ) : (
          <>
            Welcome <span className="text-primary">back.</span>
          </>
        )}
      </h1>

      {successMessage ? (
        <div className="mt-8 rounded-2xl border border-primary bg-card p-6">
          <p>{successMessage}</p>
          {chosen && checkEmail && (
            <p className="mt-2 text-sm text-muted-foreground">
              Your {chosen.name} plan is saved and ready when you sign in.
            </p>
          )}
          <button
            type="button"
            onClick={() => {
              setCheckEmail(false);
              setResetRequested(false);
              setMagicLinkSent(false);
              setResetMode(false);
              setMode("signin");
              setMsg(null);
            }}
            className="mt-4 text-sm font-semibold text-primary hover:underline"
          >
            Back to sign in
          </button>
        </div>
      ) : (
        <form onSubmit={(event) => void submit(event)} className="relative mt-8 space-y-4">
          {!resetMode && (
            <label className="block text-sm">
              Email
              <input
                type="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                autoComplete="email"
                className="mt-2 w-full rounded-xl border border-border bg-card px-4 py-3 outline-hidden focus:border-primary"
              />
            </label>
          )}

          {resetMode ? (
            <label className="block text-sm">
              New password
              <input
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                autoComplete="new-password"
                className="mt-2 w-full rounded-xl border border-border bg-card px-4 py-3 outline-hidden focus:border-primary"
              />
            </label>
          ) : (
            <label className="block text-sm">
              Password
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete={mode === "signup" ? "new-password" : "current-password"}
                className="mt-2 w-full rounded-xl border border-border bg-card px-4 py-3 outline-hidden focus:border-primary"
              />
            </label>
          )}

          {msg && (
            <p role="alert" className="text-sm text-destructive">
              {msg}
            </p>
          )}

          <button
            disabled={busy}
            className="w-full rounded-full bg-primary px-7 py-3.5 text-xs font-bold uppercase tracking-[0.2em] text-primary-foreground shadow-glow hover:bg-primary-glow disabled:opacity-60"
          >
            {busy
              ? "Please wait…"
              : resetMode
                ? "Update password"
                : mode === "signup"
                  ? "Sign up"
                  : "Sign in"}
          </button>

          {!resetMode && mode === "signin" && (
            <div className="flex flex-wrap justify-between gap-3 text-sm">
              <button
                type="button"
                disabled={busy || !email.trim()}
                onClick={() => void requestPasswordReset()}
                className="text-muted-foreground hover:text-primary disabled:opacity-50"
              >
                Forgot password?
              </button>
              <button
                type="button"
                disabled={busy || !email.trim()}
                onClick={() => void sendMagicLink()}
                className="text-muted-foreground hover:text-primary disabled:opacity-50"
              >
                Email me a sign-in link
              </button>
            </div>
          )}

          {!resetMode && (
            <button
              type="button"
              onClick={() => {
                setMode(mode === "signup" ? "signin" : "signup");
                setMsg(null);
              }}
              className="w-full text-sm text-muted-foreground hover:text-primary"
            >
              {mode === "signup"
                ? "Already have an account? Sign in"
                : "New here? Create an account"}
            </button>
          )}
        </form>
      )}
    </section>
  );
}
