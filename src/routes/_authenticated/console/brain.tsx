import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Brain, CheckCircle2, Sparkles, Target, XCircle } from "lucide-react";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  createBrainEntryFn,
  createStudioGoalFn,
  getBrainAndGoalsFn,
  runCeoBriefingFn,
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
  const [goalTarget, setGoalTarget] = useState("10000");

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
          targetValue: Number(goalTarget) || 100,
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

  function handleCeo(e: FormEvent) {
    e.preventDefault();
    ceoMut.mutate();
  }

  const data = query.data;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-3">
        <div className="rounded-2xl border border-border bg-card p-5">
          <p className="eyebrow">— Model Router Spend</p>
          <p className="mt-2 font-display text-3xl text-primary">
            {formatUsdFromCents(data?.modelCostThisMonthCents ?? 0)}
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-5">
          <p className="eyebrow">— Cache Hit Rate</p>
          <p className="mt-2 font-display text-3xl">{data?.cacheHitRatePct ?? 0}%</p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-5">
          <p className="eyebrow">— Integrations Ready</p>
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
              <div key={entry.id} className="rounded-xl border border-border bg-background p-3">
                <p className="text-xs font-mono text-primary">{entry.category}</p>
                <p className="font-medium text-sm">{entry.title}</p>
                <p className="mt-1 text-xs text-muted-foreground">{entry.content}</p>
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
              <div key={g.id} className="rounded-xl border border-border bg-background p-3 text-sm">
                <p className="font-medium">{g.title}</p>
                <p className="text-xs text-muted-foreground">
                  {g.current_value}/{g.target_value} {g.metric} · Agent: {g.owner_agent}
                </p>
              </div>
            ))}
          </div>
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
