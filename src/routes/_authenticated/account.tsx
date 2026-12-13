import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { CheckCircle2, Circle, Clock, Plus, Trash2 } from "lucide-react";
import { CtaLink } from "@/components/site/ui";
import { supabase } from "@/integrations/supabase/client";
import { formatPrice, mySelectionQuery, plansQuery, savePlanSelection } from "@/lib/plans";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  createCustomerProjectFn,
  deleteCustomerProjectFn,
  listCustomerProjectsFn,
  updateCustomerStudioProgressFn,
} from "@/lib/customer-projects.functions";
import { studios } from "@/lib/site-content";
import type { StudioStageStatus } from "@/lib/customer-projects.server";

export const Route = createFileRoute("/_authenticated/account")({
  component: Account,
  head: () => ({ meta: [{ title: "Your studio workspace — Trinity AI" }, { name: "robots", content: "noindex" }] }),
});

function nextStageStatus(current: StudioStageStatus): StudioStageStatus {
  if (current === "not_started") return "in_progress";
  if (current === "in_progress") return "completed";
  return "not_started";
}

function Account() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const plans = useQuery(plansQuery);
  const mine = useQuery(mySelectionQuery);
  const projectsQuery = useQuery({
    queryKey: ["customer-projects"],
    queryFn: async () => {
      const headers = await getConsoleAuthHeaders();
      return listCustomerProjectsFn({ headers });
    },
  });

  const [showNew, setShowNew] = useState(false);
  const [title, setTitle] = useState("");
  const [brandName, setBrandName] = useState("");
  const [bestFitStudio, setBestFitStudio] = useState<string>(studios[0].name);
  const [goals, setGoals] = useState("");

  const save = useMutation({
    mutationFn: savePlanSelection,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["plan-selection"] }),
  });

  const createProj = useMutation({
    mutationFn: async () => {
      const headers = await getConsoleAuthHeaders();
      return createCustomerProjectFn({
        data: {
          title,
          brandName,
          bestFitStudio,
          goals,
          recommendedStudios: [bestFitStudio, "AI Creative Director", "Campaign Studio"],
        },
        headers,
      });
    },
    onSuccess: async () => {
      setShowNew(false);
      setTitle("");
      setBrandName("");
      setGoals("");
      await qc.invalidateQueries({ queryKey: ["customer-projects"] });
    },
  });

  const progressMut = useMutation({
    mutationFn: async (input: { projectId: string; studioName: string; status: StudioStageStatus }) => {
      const headers = await getConsoleAuthHeaders();
      return updateCustomerStudioProgressFn({ data: input, headers });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["customer-projects"] }),
  });

  const deleteMut = useMutation({
    mutationFn: async (projectId: string) => {
      const headers = await getConsoleAuthHeaders();
      return deleteCustomerProjectFn({ data: { projectId }, headers });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["customer-projects"] }),
  });

  async function signOut() {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    await navigate({ to: "/auth", replace: true });
  }

  function handleCreate(e: FormEvent) {
    e.preventDefault();
    createProj.mutate();
  }

  const current = plans.data?.find((p) => p.slug === mine.data?.plan_slug);
  const projects = projectsQuery.data?.projects ?? [];

  return (
    <section className="mx-auto max-w-5xl px-5 pb-28 pt-36">
      <p className="eyebrow">— Your account</p>
      <h1 className="mt-4 font-display text-5xl md:text-7xl">
        {current ? (
          <>
            You're on <span className="text-primary">{current.name}.</span>
          </>
        ) : (
          "Pick your plan."
        )}
      </h1>
      {current && (
        <p className="mt-4 text-muted-foreground">
          {formatPrice(current.monthly_price_cents)} / month · saved to your account
        </p>
      )}

      <div className="mt-12 grid gap-4 md:grid-cols-3">
        {plans.data?.map((p) => {
          const active = p.slug === mine.data?.plan_slug;
          return (
            <button
              key={p.slug}
              type="button"
              disabled={save.isPending || active}
              onClick={() => save.mutate(p.slug)}
              className={`rounded-2xl border bg-card p-6 text-left transition ${
                active ? "border-primary shadow-glow" : "border-border hover:border-primary"
              }`}
            >
              <p className="eyebrow">{active ? "Current plan" : "Switch"}</p>
              <p className="mt-3 font-display text-3xl">{p.name}</p>
              <p className="mt-2 font-display text-2xl text-primary">
                {formatPrice(p.monthly_price_cents)}
                <span className="ml-1 font-sans text-sm text-muted-foreground">/ mo</span>
              </p>
            </button>
          );
        })}
      </div>
      {save.isError && <p className="mt-4 text-sm text-destructive">{save.error.message}</p>}

      {/* Customer Project Plans & Studio Progress */}
      <div className="mt-20 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="eyebrow">— Your creative workspace</p>
            <h2 className="mt-2 font-display text-4xl">Project Plans & Studio Progress</h2>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setShowNew((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-full border border-primary px-5 py-2.5 text-xs font-bold uppercase tracking-widest text-primary hover:bg-primary hover:text-primary-foreground"
            >
              <Plus className="size-3.5" /> New Project
            </button>
            <CtaLink to="/start">AI Project Planner</CtaLink>
          </div>
        </div>

        {showNew && (
          <form
            onSubmit={handleCreate}
            className="grid gap-3 rounded-2xl border border-primary/50 bg-card p-6 md:grid-cols-2"
          >
            <input
              required
              placeholder="Project title (e.g. Summer Launch Film)"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="rounded-xl border border-border bg-background px-4 py-2.5 text-sm"
            />
            <input
              required
              placeholder="Brand name"
              value={brandName}
              onChange={(e) => setBrandName(e.target.value)}
              className="rounded-xl border border-border bg-background px-4 py-2.5 text-sm"
            />
            <select
              value={bestFitStudio}
              onChange={(e) => setBestFitStudio(e.target.value)}
              className="rounded-xl border border-border bg-background px-4 py-2.5 text-sm"
            >
              {studios.map((s) => (
                <option key={s.name} value={s.name}>
                  {s.name}
                </option>
              ))}
            </select>
            <input
              placeholder="Project goals"
              value={goals}
              onChange={(e) => setGoals(e.target.value)}
              className="rounded-xl border border-border bg-background px-4 py-2.5 text-sm"
            />
            <div className="flex gap-2 md:col-span-2">
              <button
                type="submit"
                disabled={createProj.isPending}
                className="rounded-full bg-primary px-5 py-2 text-xs font-bold uppercase tracking-widest text-primary-foreground"
              >
                {createProj.isPending ? "Creating…" : "Create Project"}
              </button>
              <button
                type="button"
                onClick={() => setShowNew(false)}
                className="rounded-full border border-border px-4 py-2 text-xs"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {projects.length === 0 ? (
          <div className="rounded-2xl border border-border bg-card p-10 text-center">
            <p className="font-display text-2xl">No saved project plans yet.</p>
            <p className="mt-2 text-sm text-muted-foreground">
              Use the AI Project Planner to generate a tailored plan, or click New Project above to
              track your studio progress.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {projects.map((proj) => {
              const entries = Object.entries(proj.studio_progress);
              const completed = entries.filter(([, st]) => st === "completed").length;
              const pct = entries.length > 0 ? Math.round((completed / entries.length) * 100) : 0;

              return (
                <article key={proj.id} className="rounded-2xl border border-border bg-card p-6 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <p className="eyebrow">
                        {proj.brand_name} · Lead Studio: {proj.best_fit_studio}
                      </p>
                      <h3 className="mt-1 font-display text-3xl">{proj.title}</h3>
                      {proj.goals && (
                        <p className="mt-1 text-sm text-muted-foreground">{proj.goals}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-xs text-primary">{pct}% complete</span>
                      <button
                        type="button"
                        aria-label="Delete project"
                        onClick={() => deleteMut.mutate(proj.id)}
                        className="rounded-full border border-border p-2 text-muted-foreground hover:border-destructive hover:text-destructive"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                  </div>

                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-background">
                    <div
                      className="h-full bg-primary transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>

                  <div className="grid gap-2 sm:grid-cols-3">
                    {entries.map(([studioName, status]) => (
                      <button
                        key={studioName}
                        type="button"
                        onClick={() =>
                          progressMut.mutate({
                            projectId: proj.id,
                            studioName,
                            status: nextStageStatus(status),
                          })
                        }
                        className="flex items-center justify-between rounded-xl border border-border bg-background px-3 py-2.5 text-left text-xs transition hover:border-primary"
                      >
                        <span className="font-medium">{studioName}</span>
                        <span className="inline-flex items-center gap-1 capitalize text-muted-foreground">
                          {status === "completed" ? (
                            <CheckCircle2 className="size-3.5 text-primary" />
                          ) : status === "in_progress" ? (
                            <Clock className="size-3.5 text-primary" />
                          ) : (
                            <Circle className="size-3.5" />
                          )}
                          {status.replace("_", " ")}
                        </span>
                      </button>
                    ))}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      <div className="mt-12 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => void signOut()}
          className="rounded-full border border-border px-7 py-3.5 text-xs font-bold uppercase tracking-[0.2em] hover:border-primary"
        >
          Sign out
        </button>
        <Link to="/pricing" className="self-center text-sm text-muted-foreground hover:text-primary">
          Compare plans
        </Link>
      </div>
    </section>
  );
}
