import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  getTrinityBusinessSnapshotFn,
  runTrinityInternalActionFn,
} from "@/lib/trinity-assistant.functions";
import { formatUsdFromCents } from "@/domain/pricing";
type Action = "snapshot" | "daily_review" | "prepare_drafts";
type Request = { requestId: string; conversationId?: string; action: Action; limit: number };
export function TrinityBusinessPanel({
  conversationId,
  onConversation,
  disabled,
}: {
  conversationId?: string | undefined;
  onConversation: (id: string) => void;
  disabled: boolean;
}) {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ["trinity-business-snapshot"],
    queryFn: async () => getTrinityBusinessSnapshotFn({ headers: await getConsoleAuthHeaders() }),
    refetchInterval: 60000,
  });
  const [limit, setLimit] = useState(5),
    [pending, setPending] = useState<Request | null>(null);
  const action = useMutation({
    mutationFn: async (data: Request) =>
      runTrinityInternalActionFn({ headers: await getConsoleAuthHeaders(), data }),
    onSuccess: async (r) => {
      setPending(null);
      onConversation(r.conversationId);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["console-trinity"] }),
        qc.invalidateQueries({ queryKey: ["trinity-business-snapshot"] }),
        qc.invalidateQueries({ queryKey: ["console-queue"] }),
        qc.invalidateQueries({ queryKey: ["daily-operations-review"] }),
        qc.invalidateQueries({ queryKey: ["console-brain-goals"] }),
      ]);
    },
  });
  const start = (kind: Action) => {
    const req: Request = {
      requestId: crypto.randomUUID(),
      ...(conversationId ? { conversationId } : {}),
      action: kind,
      limit,
    };
    setPending(req);
    if (kind === "snapshot") action.mutate(req);
  };
  const d = query.data;
  return (
    <section className="rounded-2xl border border-border bg-card p-4 space-y-3">
      <div className="flex justify-between gap-2 items-center">
        <h3 className="font-display text-xl">Your business right now</h3>
        <button
          type="button"
          onClick={() => void query.refetch()}
          className="text-xs underline"
          disabled={query.isFetching}
        >
          Refresh
        </button>
      </div>
      {query.isPending && <p role="status">Loading business evidence…</p>}
      {query.isError && (
        <p role="alert" className="text-destructive text-sm">
          {query.error.message}
        </p>
      )}
      {d && (
        <>
          <div className="grid gap-2 sm:grid-cols-3">
            {[
              { name: "Recorded net collected", value: formatUsdFromCents(d.collectedCents) },
              { name: "Remaining monthly gap", value: formatUsdFromCents(d.gapCents) },
              { name: "Replies waiting", value: d.replies },
              { name: "Review drafts due", value: d.drafts },
              { name: "Overdue projects", value: d.overdue },
              { name: "Approvals waiting", value: d.pendingApprovals },
            ].map((v) => (
              <div key={v.name} className="rounded-lg border border-border p-2">
                <p className="text-xs text-muted-foreground">{v.name}</p>
                <p className="font-semibold">{v.value}</p>
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            As of {new Date(d.capturedAt).toLocaleString()} · {d.timezone}. Recorded data, not
            reconciled provider balances.
          </p>
          {d.uncertain > 0 && (
            <p role="status" className="text-sm text-destructive">
              {d.uncertain} uncertain sends need reconciliation before retrying.
            </p>
          )}
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={disabled || !!pending || !d}
          onClick={() => start("snapshot")}
          className="rounded-full border px-3 py-2 text-xs"
        >
          Save live briefing in chat
        </button>
        <button
          type="button"
          disabled={disabled || !!pending || !d}
          onClick={() => start("daily_review")}
          className="rounded-full border px-3 py-2 text-xs"
        >
          Prepare today's priorities
        </button>
        <button
          type="button"
          disabled={disabled || !!pending || !d}
          onClick={() => start("prepare_drafts")}
          className="rounded-full border px-3 py-2 text-xs"
        >
          Prepare outreach drafts
        </button>
        <label className="text-xs">
          Batch size{" "}
          <select
            value={limit}
            disabled={!!pending}
            onChange={(e) => setLimit(Number(e.target.value))}
            className="rounded border border-border bg-background p-1"
          >
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
      </div>
      {pending && (
        <div className="rounded-lg border border-border p-3 space-y-2 text-sm">
          <p>
            {pending.action === "daily_review"
              ? "Create or retrieve today's specialist task review."
              : pending.action === "prepare_drafts"
                ? "Prepare up to " +
                  pending.limit +
                  " private approval drafts. Nothing will be sent."
                : "Save a live briefing."}
          </p>
          <button
            type="button"
            disabled={action.isPending || disabled}
            onClick={() => action.mutate(pending)}
            className="rounded-full bg-primary px-3 py-2 text-xs text-primary-foreground"
          >
            {action.isPending
              ? "Running…"
              : action.isError
                ? "Retry same request"
                : "Confirm action"}
          </button>
          <button
            type="button"
            disabled={action.isPending}
            onClick={() => {
              setPending(null);
              action.reset();
            }}
            className="ml-2 underline text-xs"
          >
            {action.isError ? "Dismiss and check history" : "Cancel"}
          </button>
          {action.isError && (
            <p role="alert" className="text-xs text-destructive">
              {action.error.message}
            </p>
          )}
        </div>
      )}
      {action.isSuccess && (
        <p role="status" className="text-xs text-primary">
          Result saved in your TRINITY conversation.
        </p>
      )}
      <div className="flex gap-3 flex-wrap text-xs">
        <Link to="/console/queue" className="underline">
          Approval queue
        </Link>
        <Link to="/console/pipeline" className="underline">
          Clients & pipeline
        </Link>
        <Link to="/console/brain" className="underline">
          Specialist tasks
        </Link>
      </div>
    </section>
  );
}

// Compatibility for existing imports; same component, no duplicate implementation.
export { TrinityBusinessPanel as MuseBusinessPanel };
