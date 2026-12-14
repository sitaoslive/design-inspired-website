import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CheckCircle2, Circle, Clock, ExternalLink, Plus, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { CtaLink } from "@/components/site/ui";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import type { CustomerBrand } from "@/lib/customer-brands.server";
import {
  createCustomerProjectFn,
  deleteCustomerProjectFn,
  updateCustomerStudioProgressFn,
} from "@/lib/customer-projects.functions";
import type { CustomerProjectRow, StudioStageStatus } from "@/lib/customer-projects.server";
import { studios } from "@/lib/site-content";
import type { BrandDnaRow } from "@/lib/studios.server";

function nextStageStatus(current: StudioStageStatus): StudioStageStatus {
  if (current === "not_started") return "in_progress";
  if (current === "in_progress") return "completed";
  return "not_started";
}

export function AccountProjectsSection({
  projects,
  brands,
  savedDna,
}: {
  projects: CustomerProjectRow[];
  brands: CustomerBrand[];
  savedDna: BrandDnaRow | null | undefined;
}) {
  const qc = useQueryClient();
  const [projectBrandId, setProjectBrandId] = useState("");
  const [showNew, setShowNew] = useState(false);
  const [projectFilter, setProjectFilter] = useState("");
  const [title, setTitle] = useState("");
  const [brandName, setBrandName] = useState("");
  const [bestFitStudio, setBestFitStudio] = useState<string>(studios[0].name);
  const [goals, setGoals] = useState("");

  const createProj = useMutation({
    mutationFn: async () => {
      const headers = await getConsoleAuthHeaders();
      return createCustomerProjectFn({
        data: {
          title,
          brandName,
          ...(projectBrandId ? { brandId: projectBrandId } : {}),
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
      setProjectBrandId("");
      setGoals("");
      await qc.invalidateQueries({ queryKey: ["customer-projects"] });
    },
  });

  const progressMut = useMutation({
    mutationFn: async (input: {
      projectId: string;
      studioName: string;
      status: StudioStageStatus;
    }) => {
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

  function handleCreate(e: FormEvent) {
    e.preventDefault();
    createProj.mutate();
  }

  return (
    <div id="creative-projects" className="scroll-mt-28 mt-20 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="eyebrow">— Your creative workspace</p>
          <h2 className="mt-2 font-display text-4xl">Project Plans & Studio Progress</h2>
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            type="search"
            placeholder="Filter projects…"
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="rounded-full border border-border bg-card px-4 py-2 text-xs"
          />
          <button
            type="button"
            onClick={() => {
              setShowNew((v) => !v);
              if (!brandName && savedDna) setBrandName(savedDna.brand_name);
            }}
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
            readOnly={!!projectBrandId}
            value={brandName}
            onChange={(e) => setBrandName(e.target.value)}
            className="rounded-xl border border-border bg-background px-4 py-2.5 text-sm"
          />
          <label className="text-xs">
            Saved brand profile
            <select
              value={projectBrandId}
              onChange={(e) => {
                const id = e.target.value;
                setProjectBrandId(id);
                setBrandName(
                  brands.find((b) => b.id === id)?.brand_name ?? savedDna?.brand_name ?? "",
                );
              }}
              className="mt-1 w-full rounded-xl border border-border bg-background px-4 py-2.5 text-sm"
            >
              <option value="">Primary brand / custom name</option>
              {brands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.brand_name}
                </option>
              ))}
            </select>
          </label>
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
          {projects
            .filter((proj) => {
              const q = projectFilter.trim().toLowerCase();
              if (!q) return true;
              return (
                proj.title.toLowerCase().includes(q) ||
                proj.brand_name.toLowerCase().includes(q) ||
                proj.best_fit_studio.toLowerCase().includes(q)
              );
            })
            .map((proj) => {
              const entries = Object.entries(proj.studio_progress);
              const completed = entries.filter(([, st]) => st === "completed").length;
              const pct = entries.length > 0 ? Math.round((completed / entries.length) * 100) : 0;

              return (
                <article
                  key={proj.id}
                  className="rounded-2xl border border-border bg-card p-6 space-y-4"
                >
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
                      <div
                        key={studioName}
                        className="flex items-center justify-between rounded-xl border border-border bg-background px-3 py-2.5 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            progressMut.mutate({
                              projectId: proj.id,
                              studioName,
                              status: nextStageStatus(status),
                            })
                          }
                          className="flex flex-1 items-center justify-between gap-2 text-left transition hover:text-primary"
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
                        <Link
                          to="/studio"
                          search={{ name: studioName, projectId: proj.id }}
                          aria-label={`Open ${studioName}`}
                          className="ml-2 text-muted-foreground hover:text-primary"
                        >
                          <ExternalLink className="size-3.5" />
                        </Link>
                      </div>
                    ))}
                  </div>
                </article>
              );
            })}
        </div>
      )}
    </div>
  );
}
