import { N8nPolicyPanel } from "./N8nPolicyPanel";
import { N8nReconciliationPanel } from "./N8nReconciliationPanel";
import { InferenceReconciliationPanel } from "./InferenceReconciliationPanel";
import { useQuery } from "@tanstack/react-query";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import { getOperationalHealthFn } from "@/lib/operational-health.functions";

export function OperationalHealthPanel() {
  const q = useQuery({
    queryKey: ["trinity-operational-health"],
    queryFn: async () => getOperationalHealthFn({ headers: await getConsoleAuthHeaders() }),
    refetchInterval: 60000,
  });
  return (
    <section className="rounded-xl border border-border p-4 space-y-3">
      <h3 className="font-display text-xl">Is my business running?</h3>
      <p className="text-xs text-muted-foreground">
        Live worker heartbeat evidence, not a certification of provider permissions or successful
        delivery.
      </p>
      {q.isPending && <p className="text-xs">Checking runtime…</p>}
      {q.error && (
        <p role="alert" className="text-xs text-destructive">
          {q.error.message}
        </p>
      )}
      {q.data && (
        <>
          <p className="text-xs">
            Database: {q.data.runtimeRef ?? "Custom or unknown host"} ·{" "}
            {q.data.projectVerified ? "Matches approved reference" : "Reference not confirmed"}
          </p>
          {q.data.workers.map((w) => (
            <p key={w.name} className="flex justify-between gap-2 text-xs">
              <span>{w.name}</span>
              <span>
                {!w.enabled
                  ? "Disabled"
                  : w.healthyTick
                    ? "Recent tick completed"
                    : "No recent successful tick"}
                {w.lastFinished ? " · " + new Date(w.lastFinished).toLocaleTimeString() : ""}
              </span>
            </p>
          ))}
          <p className="text-xs">
            {q.data.pendingMessages} messages pending · {q.data.reviewMessages} messages require
            review
          </p>
          <p className="text-xs">
            {q.data.uncertainAttempts} uncertain inference attempts · $
            {(q.data.uncertainCents / 100).toFixed(2)} reserved for reconciliation
          </p>
          <InferenceReconciliationPanel />
          <N8nPolicyPanel />
          <N8nReconciliationPanel />
        </>
      )}
    </section>
  );
}
