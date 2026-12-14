import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  prepareCommercialDraftsFn,
  getCommercialScheduleFn,
  saveCommercialScheduleFn,
} from "@/lib/commercial-execution.functions";
export function CommercialExecutionPanel() {
  const qc = useQueryClient(),
    [limit, setLimit] = useState(5);
  const prepare = useMutation({
    mutationFn: async () =>
      prepareCommercialDraftsFn({ headers: await getConsoleAuthHeaders(), data: { limit } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["console-queue"] }),
  });
  const schedule = useQuery({
    queryKey: ["commercial-schedule"],
    queryFn: async () => getCommercialScheduleFn({ headers: await getConsoleAuthHeaders() }),
    refetchInterval: 60000,
  });
  const save = useMutation({
    mutationFn: async (data: { enabled: boolean; limit: number }) =>
      saveCommercialScheduleFn({ headers: await getConsoleAuthHeaders(), data }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["commercial-schedule"] }),
  });
  return (
    <section className="rounded-2xl border border-border bg-card p-5 space-y-3">
      <p className="eyebrow">— Commercial execution</p>
      <h3 className="font-display text-2xl">Prepare qualified opportunities</h3>
      <p className="text-sm text-muted-foreground">
        Select up to five previously qualified prospects with ready, quality-checked demos, sourced
        email addresses and no existing outreach. Trinity creates private review drafts only; each
        send still needs your approval.
      </p>
      <label className="block text-sm">
        Maximum drafts
        <select
          value={limit}
          onChange={(e) => setLimit(Number(e.target.value))}
          className="ml-2 rounded-lg border bg-background p-2"
        >
          {[1, 2, 3, 4, 5].map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </label>
      <button
        type="button"
        disabled={prepare.isPending}
        onClick={() => prepare.mutate()}
        className="rounded-full bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50"
      >
        {prepare.isPending ? "Preparing…" : "Prepare review drafts"}
      </button>
      {prepare.isError && (
        <p role="alert" className="text-sm text-destructive">
          {prepare.error.message}
        </p>
      )}
      {prepare.isSuccess && (
        <p role="status" className="text-sm">
          {prepare.data.created
            ? prepare.data.created + " drafts saved."
            : "No eligible new drafts or queue capacity."}{" "}
          No messages sent.{" "}
          <Link to="/console/queue" className="text-primary underline">
            Open approval queue
          </Link>
        </p>
      )}
      <details className="rounded-xl border border-border p-3 space-y-2">
        <summary className="cursor-pointer text-sm font-semibold">
          Automatic daily draft preparation
        </summary>
        {schedule.isError && (
          <p role="alert" className="text-xs text-destructive">
            {schedule.error.message}
          </p>
        )}
        {schedule.data && (
          <>
            <p className="text-xs text-muted-foreground">
              {schedule.data.reviewEnabled && schedule.data.workerActive
                ? "Daily review scheduler has a recent heartbeat."
                : "Enable the daily review schedule above and configure its database worker before relying on automation."}
            </p>
            <form
              key={String(schedule.data.enabled) + schedule.data.limit}
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                save.mutate({ enabled: f.has("enabled"), limit: Number(f.get("limit")) });
              }}
              className="space-y-2"
            >
              <label className="flex items-center gap-2 text-sm">
                <input name="enabled" type="checkbox" defaultChecked={schedule.data.enabled} />
                Prepare eligible drafts during the daily review
              </label>
              <label className="text-sm">
                Daily batch size
                <select
                  name="limit"
                  defaultValue={schedule.data.limit}
                  className="ml-2 rounded-lg border bg-background p-2"
                >
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
              <p className="text-xs">Never sends messages or calls an external provider.</p>
              <button
                disabled={save.isPending}
                className="rounded-full border border-primary px-3 py-1.5 text-xs text-primary"
              >
                Save automation
              </button>
            </form>
            {schedule.data.lastAt && (
              <p className="text-xs">
                Last batch: {schedule.data.lastCreated} drafts ·{" "}
                {new Date(schedule.data.lastAt).toLocaleString()}
              </p>
            )}
          </>
        )}
        {save.isSuccess && (
          <p role="status" className="text-xs text-primary">
            Preference saved.
          </p>
        )}
        {save.isError && (
          <p role="alert" className="text-xs text-destructive">
            {save.error.message}
          </p>
        )}
      </details>
    </section>
  );
}
