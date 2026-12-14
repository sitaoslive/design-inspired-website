import { SemanticMemoryPanel } from "@/components/console/SemanticMemoryPanel";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Brain, CheckCircle2, Sparkles, Target, Trash2, XCircle } from "lucide-react";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  createAgentTaskFn,
  createBrainEntryFn,
  createStudioGoalFn,
  deleteBrainEntryFn,
  getBrainAndGoalsFn,
  runCeoBriefingFn,
  runSpecialistReviewFn,
  updateAgentTaskStatusFn,
  updateStudioGoalFn,
} from "@/lib/console.functions";
import { formatUsdFromCents } from "@/domain/pricing";

export const Route = createFileRoute("/_authenticated/console/brain")({
  component: BrainAndCeoPage,
});

function BrainAndCeoPage() {
  const qc = useQueryClient();
  const [ceoPrompt, setCeoPrompt] = useState("What are today's top 3 revenue priorities?");
  const [brainTitle, setBrainTitle] = useState("");
  const [brainContent, setBrainContent] = useState("");
  const [goalTitle, setGoalTitle] = useState("");
  const [goalMetric, setGoalMetric] = useState("monthly_revenue_usd");
  const [goalTarget, setGoalTarget] = useState("40000");
  const [taskTitle, setTaskTitle] = useState("");
  const [taskAgent, setTaskAgent] = useState<
    "trinity_ceo" | "researcher" | "demo_director" | "closer" | "delivery_lead"
  >("researcher");

  const query = useQuery({
    queryKey: ["console-brain-goals"],
    queryFn: async () => {
      const headers = await getConsoleAuthHeaders();
      return getBrainAndGoalsFn({ headers });
    },
  });

  const ceoMut = useMutation({
    mutationFn: async () => {
      const headers = await getConsoleAuthHeaders();
      return runCeoBriefingFn({ data: { prompt: ceoPrompt }, headers });
    },
  });

  const brainMut = useMutation({
    mutationFn: async () => {
      const headers = await getConsoleAuthHeaders();
      return createBrainEntryFn({
        data: {
          category: "playbook",
          title: brainTitle,
          content: brainContent,
          tags: [],
        },
        headers,
      });
    },
    onSuccess: async () => {
      setBrainTitle("");
      setBrainContent("");
      await qc.invalidateQueries({ queryKey: ["console-brain-goals"] });
    },
  });

  const goalMut = useMutation({
    mutationFn: async () => {
      const headers = await getConsoleAuthHeaders();
      return createStudioGoalFn({
        data: {
          title: goalTitle,
          metric: goalMetric,
          targetValue: Number(goalTarget),
          currentValue: 0,
          ownerAgent: "trinity_ceo",
        },
        headers,
      });
    },
    onSuccess: async () => {
      setGoalTitle("");
      await qc.invalidateQueries({ queryKey: ["console-brain-goals"] });
    },
  });

  const taskMut = useMutation({
    mutationFn: async () => {
      const headers = await getConsoleAuthHeaders();
      return createAgentTaskFn({ data: { agent: taskAgent, title: taskTitle }, headers });
    },
    onSuccess: async () => {
      setTaskTitle("");
      await qc.invalidateQueries({ queryKey: ["console-brain-goals"] });
    },
  });

  const evidenceMut = useMutation({
    mutationFn: async (taskId: string) =>
      runSpecialistReviewFn({ headers: await getConsoleAuthHeaders(), data: { taskId } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["console-brain-goals"] }),
  });
  const taskStatusMut = useMutation({
    mutationFn: async (input: {
      taskId: string;
      status: "queued" | "running" | "completed" | "failed";
    }) => {
      const headers = await getConsoleAuthHeaders();
      return updateAgentTaskStatusFn({ data: input, headers });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["console-brain-goals"] }),
  });

  const deleteBrainMut = useMutation({
    mutationFn: async (entryId: string) => {
      const headers = await getConsoleAuthHeaders();
      return deleteBrainEntryFn({ data: { entryId }, headers });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["console-brain-goals"] }),
  });

  const updateGoalMut = useMutation({
    mutationFn: async (input: {
      goalId: string;
      currentValue: number;
      status: "active" | "achieved" | "paused" | "archived";
    }) => {
      const headers = await getConsoleAuthHeaders();
      return updateStudioGoalFn({ data: input, headers });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["console-brain-goals"] }),
  });

  function handleCeo(e: FormEvent) {
    e.preventDefault();
    ceoMut.mutate();
  }

  const data = query.data;

  if (query.isPending) return <p role="status">Loading Company Brain…</p>;
  if (query.isError)
    return (
      <div role="alert" className="space-y-2">
        <p>{query.error.message}</p>
        <button
          type="button"
          onClick={() => void query.refetch()}
          className="underline text-primary"
        >
          Retry
        </button>
      </div>
    );
  return (
    <div className="space-y-6">
      <SemanticMemoryPanel />
      <div className="grid gap-4 md:grid-cols-3">
        <div className="rounded-2xl border border-border bg-card p-5">
          <p className="eyebrow">— Recent Model Router Spend</p>
          <p className="mt-2 font-display text-3xl text-primary">
            {formatUsdFromCents(data?.modelCostThisMonthCents ?? 0)}
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-5">
          <p className="eyebrow">— Cache Hit Rate</p>
          <p className="mt-2 font-display text-3xl">{data?.cacheHitRatePct ?? 0}%</p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-5">
          <p className="eyebrow">— Integrations Configured</p>
          <p className="mt-2 font-display text-3xl">
            {(data?.integrations ?? []).filter((i) => i.configured).length}/
            {(data?.integrations ?? []).length}
          </p>
        </div>
      </div>

      <div className="rounded-2xl border border-primary/40 bg-card p-5">
        <div className="flex items-center gap-2">
          <Sparkles className="size-4 text-primary" />
          <h2 className="font-display text-2xl">Trinity CEO Briefing</h2>
        </div>
        <form onSubmit={handleCeo} className="mt-3 flex flex-col gap-3 md:flex-row">
          <input
            value={ceoPrompt}
            onChange={(e) => setCeoPrompt(e.target.value)}
            className="flex-1 rounded-xl border border-border bg-background px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={ceoMut.isPending}
            className="rounded-full bg-primary px-5 py-2 text-xs font-bold uppercase tracking-wider text-primary-foreground"
          >
            {ceoMut.isPending ? "Thinking…" : "Ask Trinity CEO"}
          </button>
        </form>
        {ceoMut.isError && (
          <p role="alert" className="text-sm text-destructive">
            {ceoMut.error.message}
          </p>
        )}
        {ceoMut.data && (
          <div className="mt-4 rounded-xl border border-border bg-background p-4 text-sm">
            <p className="mb-2 font-mono text-[11px] text-muted-foreground">
              Model: {ceoMut.data.model} · Cache hit: {String(ceoMut.data.cacheHit)}
            </p>
            <pre className="whitespace-pre-wrap font-sans">{ceoMut.data.briefing}</pre>
          </div>
        )}
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Brain className="size-4 text-primary" />
            <h3 className="font-display text-xl">Company Brain</h3>
          </div>
          <div className="space-y-2">
            <input
              placeholder="Knowledge title (e.g. Beauty niche hook)"
              value={brainTitle}
              onChange={(e) => setBrainTitle(e.target.value)}
              className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm"
            />
            <textarea
              rows={3}
              placeholder="Playbook, objection, or brand insight…"
              value={brainContent}
              onChange={(e) => setBrainContent(e.target.value)}
              className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm"
            />
            <button
              type="button"
              disabled={!brainTitle || !brainContent || brainMut.isPending}
              onClick={() => brainMut.mutate()}
              className="rounded-full border border-primary px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-primary"
            >
              Save to Brain
            </button>
          </div>
          <div className="space-y-2">
            {(data?.brainEntries ?? []).map((entry) => (
              <div
                key={entry.id}
                className="rounded-xl border border-border bg-background p-3 flex items-start justify-between gap-2"
              >
                <div>
                  <p className="text-xs font-mono text-primary">{entry.category}</p>
                  <p className="font-medium text-sm">{entry.title}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{entry.content}</p>
                </div>
                <button
                  type="button"
                  aria-label="Delete brain entry"
                  onClick={() => deleteBrainMut.mutate(entry.id)}
                  className="rounded-lg border border-border p-1.5 text-muted-foreground hover:border-destructive hover:text-destructive"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Target className="size-4 text-primary" />
            <h3 className="font-display text-xl">Goal Engine</h3>
          </div>
          <div className="grid gap-2 md:grid-cols-3">
            <input
              placeholder="Goal title"
              value={goalTitle}
              onChange={(e) => setGoalTitle(e.target.value)}
              className="rounded-xl border border-border bg-background px-3 py-2 text-sm"
            />
            <input
              placeholder="Metric"
              value={goalMetric}
              onChange={(e) => setGoalMetric(e.target.value)}
              className="rounded-xl border border-border bg-background px-3 py-2 text-sm"
            />
            <input
              type="number"
              placeholder="Target"
              value={goalTarget}
              onChange={(e) => setGoalTarget(e.target.value)}
              className="rounded-xl border border-border bg-background px-3 py-2 text-sm"
            />
          </div>
          <button
            type="button"
            disabled={!goalTitle || goalMut.isPending}
            onClick={() => goalMut.mutate()}
            className="rounded-full border border-primary px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-primary"
          >
            Add Goal
          </button>
          <div className="space-y-2">
            {(data?.goals ?? []).map((g) => (
              <div
                key={g.id}
                className="rounded-xl border border-border bg-background p-3 text-sm flex flex-wrap items-center justify-between gap-2"
              >
                <div>
                  <p className="font-medium">{g.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {g.current_value}/{g.target_value} {g.metric} · {g.status} · Agent:{" "}
                    {g.owner_agent}
                  </p>
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      updateGoalMut.mutate({
                        goalId: g.id,
                        currentValue:
                          g.current_value + Math.max(1, Math.round(g.target_value * 0.1)),
                        status: "active",
                      })
                    }
                    className="rounded-full border border-border px-2.5 py-1 text-[11px] hover:border-primary"
                  >
                    +10%
                  </button>
                  {g.status !== "achieved" && (
                    <button
                      type="button"
                      onClick={() =>
                        updateGoalMut.mutate({
                          goalId: g.id,
                          currentValue: g.target_value,
                          status: "achieved",
                        })
                      }
                      className="rounded-full border border-primary/50 px-2.5 py-1 text-[11px] text-primary hover:bg-primary/10"
                    >
                      Mark Achieved
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
        <p className="eyebrow">— Specialist Task Registry ({data?.agentTasks.length ?? 0})</p>
        <p className="text-xs text-muted-foreground">
          Run a specialist review to retrieve current database evidence without AI tokens.
          Completing the recommended action still requires your confirmation.
        </p>
        {evidenceMut.isError && (
          <p role="alert" className="text-xs text-destructive">
            {evidenceMut.error.message}
          </p>
        )}
        {taskStatusMut.isError && (
          <p role="alert" className="text-xs text-destructive">
            {taskStatusMut.error.message}
          </p>
        )}
        <div className="grid gap-2 md:grid-cols-[1fr_200px_auto]">
          <input
            placeholder="Assign task (e.g. Research 20 beauty brands in Miami)"
            value={taskTitle}
            onChange={(e) => setTaskTitle(e.target.value)}
            className="rounded-xl border border-border bg-background px-3 py-2 text-sm"
          />
          <select
            value={taskAgent}
            onChange={(e) => {
              const v = e.target.value;
              if (
                v === "trinity_ceo" ||
                v === "researcher" ||
                v === "demo_director" ||
                v === "closer" ||
                v === "delivery_lead"
              ) {
                setTaskAgent(v);
              }
            }}
            className="rounded-xl border border-border bg-background px-3 py-2 text-sm"
          >
            <option value="researcher">Researcher</option>
            <option value="demo_director">Demo Director</option>
            <option value="closer">Closer</option>
            <option value="delivery_lead">Delivery Lead</option>
            <option value="trinity_ceo">Trinity CEO</option>
          </select>
          <button
            type="button"
            disabled={!taskTitle.trim() || taskMut.isPending}
            onClick={() => taskMut.mutate()}
            className="rounded-full border border-primary px-4 py-2 text-xs font-bold uppercase tracking-wider text-primary"
          >
            Assign Task
          </button>
        </div>
        <div className="space-y-2">
          {(data?.agentTasks ?? []).map((t) => (
            <div
              key={t.id}
              className="space-y-3 rounded-xl border border-border bg-background px-4 py-3 text-xs"
            >
              <div>
                <span className="font-mono text-primary">[{t.agent}]</span>{" "}
                <strong>{t.title}</strong> · status: {t.status}
                {t.review_id && (
                  <p className="mt-1 text-muted-foreground">
                    Daily review priority · Requires human action
                  </p>
                )}
                {t.result_summary && (
                  <p className="mt-1 whitespace-pre-wrap text-muted-foreground">
                    {t.result_summary}
                  </p>
                )}
                {t.evidence && (
                  <div className="mt-2 space-y-2 rounded-lg border border-border p-3">
                    <p className="font-semibold">
                      Evidence checked: {new Date(t.evidence.capturedAt).toLocaleString()}
                    </p>
                    <p>
                      {t.evidence.unit === "cents"
                        ? formatUsdFromCents(t.evidence.value)
                        : `${t.evidence.value} matching records`}
                    </p>
                    {t.evidence.records.map((r) => (
                      <div key={r.id} className="border-t border-border pt-1">
                        <strong>{r.label}</strong>
                        <p>{r.detail}</p>
                      </div>
                    ))}
                    {t.evidence.unit === "records" &&
                      t.evidence.value > t.evidence.records.length && (
                        <p className="text-muted-foreground">Showing up to 20 matching records.</p>
                      )}
                    <p>{t.evidence.nextAction}</p>
                  </div>
                )}
              </div>
              {t.review_id && ["queued", "running"].includes(t.status) && (
                <button
                  type="button"
                  disabled={evidenceMut.isPending || taskStatusMut.isPending}
                  onClick={() => evidenceMut.mutate(t.id)}
                  className="rounded-full bg-primary px-3 py-2 text-primary-foreground disabled:opacity-50"
                >
                  {evidenceMut.isPending && evidenceMut.variables === t.id
                    ? "Checking…"
                    : t.evidence
                      ? "Refresh review"
                      : "Run specialist review"}
                </button>
              )}
              {t.status !== "completed" && (
                <button
                  type="button"
                  disabled={taskStatusMut.isPending || evidenceMut.isPending}
                  onClick={() => taskStatusMut.mutate({ taskId: t.id, status: "completed" })}
                  className="rounded-full border border-border px-3 py-1 hover:border-primary"
                >
                  Confirm manually done
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-2xl border border-border bg-card p-5">
        <p className="eyebrow">— External Integration Readiness</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          {(data?.integrations ?? []).map((item) => (
            <div
              key={item.provider}
              className="flex items-start justify-between rounded-xl border border-border bg-background p-3 text-xs"
            >
              <div>
                <p className="font-bold uppercase">{item.provider}</p>
                {!item.configured && (
                  <p className="mt-1 text-muted-foreground">
                    Missing: {item.missingEnv.join(", ")}
                  </p>
                )}
              </div>
              {item.configured ? (
                <CheckCircle2 className="size-4 text-primary" />
              ) : (
                <XCircle className="size-4 text-muted-foreground" />
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
