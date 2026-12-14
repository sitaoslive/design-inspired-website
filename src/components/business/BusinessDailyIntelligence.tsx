import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, Bell, RefreshCw, Sparkles } from "lucide-react";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  readCustomerDailyIntelligenceFn,
  refreshCustomerDailyIntelligenceFn,
  saveCustomerDailyIntelligenceFn,
} from "@/lib/customer-daily-intelligence.functions";
import type { BusinessTab, CustomerBusinessProfile } from "@/domain/customer-business";

export function BusinessDailyIntelligence({
  profile,
  onNavigate,
}: {
  profile: CustomerBusinessProfile;
  onNavigate: (tab: BusinessTab) => void;
}) {
  const qc = useQueryClient();
  const key = ["customer-daily-intelligence", profile.id];
  const query = useQuery({
    queryKey: key,
    queryFn: async () =>
      readCustomerDailyIntelligenceFn({ headers: await getConsoleAuthHeaders() }),
    refetchInterval: 60000,
  });
  const refresh = useMutation({
    mutationFn: async () =>
      refreshCustomerDailyIntelligenceFn({ headers: await getConsoleAuthHeaders() }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: key });
    },
  });
  const preference = useMutation({
    mutationFn: async (input: { enabled: boolean; hour: number }) =>
      saveCustomerDailyIntelligenceFn({ data: input, headers: await getConsoleAuthHeaders() }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: key });
    },
  });
  const settings = query.data;
  const briefing = settings?.briefing;
  const evidence = briefing?.evidence;
  const attention = evidence ? evidence.pendingApprovals + evidence.blockedApprovals : 0;
  return (
    <section className="relative isolate overflow-hidden rounded-3xl border border-primary/30 bg-card p-6 md:p-8">
      <div className="pointer-events-none absolute inset-0 -z-10 trinity-glow-panel" />
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="eyebrow flex items-center gap-2">
            <Sparkles className="size-4 text-primary" /> Your daily intelligence
          </p>
          <h2 className="mt-3 font-display text-4xl md:text-5xl">
            {evidence
              ? attention
                ? "A few things need you."
                : evidence.overdueTasks
                  ? "Let's clear the bottlenecks."
                  : "Here's where you stand."
              : "Start with a clearer day."}
          </h2>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">
            {profile.primaryGoal ? `Your focus: ${profile.primaryGoal}. ` : ""}I review the business
            information you've recorded, so you don't have to start with a prompt.
          </p>
        </div>
        <button
          type="button"
          disabled={refresh.isPending}
          onClick={() => refresh.mutate()}
          className="inline-flex items-center gap-2 rounded-full border border-primary/50 px-4 py-2 text-xs font-semibold text-primary disabled:opacity-50"
        >
          <RefreshCw className="size-4" /> {refresh.isPending ? "Reviewing…" : "Review now"}
        </button>
      </div>
      {query.isError && (
        <p role="alert" className="mt-5 text-sm text-destructive">
          {query.error.message}
        </p>
      )}
      {refresh.isError && (
        <p role="alert" className="mt-5 text-sm text-destructive">
          {refresh.error.message}
        </p>
      )}
      {query.isPending && (
        <p role="status" className="mt-5 text-sm text-muted-foreground">
          Checking recorded business signals…
        </p>
      )}
      {evidence && briefing ? (
        <>
          <div className="mt-7 grid gap-3 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => onNavigate("approvals")}
              className="rounded-2xl border border-border bg-background p-5 text-left hover:border-primary"
            >
              <p className="text-xs text-muted-foreground">Decisions and connections</p>
              <p className="mt-2 font-display text-4xl text-primary">{attention}</p>
              <span className="mt-3 flex items-center gap-2 text-xs">
                Review <ArrowUpRight className="size-3" />
              </span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate("business")}
              className="rounded-2xl border border-border bg-background p-5 text-left hover:border-primary"
            >
              <p className="text-xs text-muted-foreground">Overdue goals and tasks</p>
              <p className="mt-2 font-display text-4xl">
                {evidence.overdueGoals + evidence.overdueTasks}
              </p>
              <span className="mt-3 flex items-center gap-2 text-xs">
                Prioritize <ArrowUpRight className="size-3" />
              </span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate("settings")}
              className="rounded-2xl border border-border bg-background p-5 text-left hover:border-primary"
            >
              <p className="text-xs text-muted-foreground">Recorded connected systems</p>
              <p className="mt-2 font-display text-4xl">{evidence.connectedApps}</p>
              <span className="mt-3 flex items-center gap-2 text-xs">
                {evidence.unhealthyApps} need attention <ArrowUpRight className="size-3" />
              </span>
            </button>
          </div>
          <p className="mt-5 text-sm">
            {evidence.completedToday} tasks recorded as completed today. {evidence.goals} active
            goals, {evidence.openTasks} open tasks.
          </p>
          {evidence.nextTasks.length > 0 && (
            <div className="mt-4 rounded-2xl border border-border bg-background p-4">
              <p className="text-xs font-bold uppercase tracking-wider text-primary">
                Next priorities
              </p>
              {evidence.nextTasks.map((task) => (
                <p key={task.id} className="mt-3 text-sm">
                  {task.title}{" "}
                  <span className="text-xs text-muted-foreground">
                    · {task.status.replaceAll("_", " ")}
                  </span>
                </p>
              ))}
            </div>
          )}
          <p className="mt-3 text-xs text-muted-foreground">
            Snapshot for {briefing.localDay} · {new Date(briefing.observedAt).toLocaleString()} ·
            recorded workspace data, not live CRM or financial metrics.
          </p>
        </>
      ) : (
        <p className="mt-6 rounded-xl bg-background p-4 text-sm text-muted-foreground">
          No review has been recorded yet. Tap Review now to generate your first evidence-backed
          briefing.
        </p>
      )}
      {settings && (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-border pt-5">
          <div>
            <p className="flex items-center gap-2 text-sm font-semibold">
              <Bell className="size-4 text-primary" /> Daily review preference
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              In-app briefing at {settings.hour}:00 ({profile.timezone}) when the server scheduler
              is configured. No external messages.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label className="sr-only" htmlFor="muse-review-hour">
              Review hour
            </label>
            <select
              id="muse-review-hour"
              value={settings.hour}
              disabled={preference.isPending}
              onChange={(event) =>
                preference.mutate({ enabled: settings.enabled, hour: Number(event.target.value) })
              }
              className="rounded-lg border border-border bg-background p-2 text-xs"
            >
              {Array.from({ length: 24 }, (_, hour) => (
                <option key={hour} value={hour}>
                  {String(hour).padStart(2, "0")}:00
                </option>
              ))}
            </select>
            <button
              type="button"
              aria-pressed={settings.enabled}
              disabled={preference.isPending}
              onClick={() => preference.mutate({ enabled: !settings.enabled, hour: settings.hour })}
              className="rounded-full border border-primary px-4 py-2 text-xs font-semibold text-primary disabled:opacity-50"
            >
              {settings.enabled ? "Pause daily review" : "Enable daily review"}
            </button>
          </div>
        </div>
      )}
      {preference.isError && (
        <p role="alert" className="mt-3 text-xs text-destructive">
          {preference.error.message}
        </p>
      )}
    </section>
  );
}
