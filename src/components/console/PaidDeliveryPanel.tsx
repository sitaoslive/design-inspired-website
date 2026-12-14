import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import { listPaidDeliveryJobsFn, runPaidDeliveryJobsFn } from "@/lib/paid-delivery.functions";
export function PaidDeliveryPanel() {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ["paid-delivery-jobs"],
    queryFn: async () => listPaidDeliveryJobsFn({ headers: await getConsoleAuthHeaders() }),
  });
  const run = useMutation({
    mutationFn: async () => runPaidDeliveryJobsFn({ headers: await getConsoleAuthHeaders() }),
    onSettled: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["paid-delivery-jobs"] }),
        qc.invalidateQueries({ queryKey: ["console-brain-goals"] }),
        qc.invalidateQueries({ queryKey: ["console-queue"] }),
      ]);
    },
  });
  return (
    <section className="rounded-2xl border border-border bg-card p-4 space-y-3">
      <h3 className="font-display text-xl">Paid client fulfilment</h3>
      <p className="text-sm text-muted-foreground">
        Verified payment jobs prepare onboarding or recurring production tasks for your delivery
        specialist. No client message, media generation or publishing is triggered here.
      </p>
      <div className="flex flex-wrap gap-3 items-center">
        <button
          type="button"
          disabled={run.isPending || query.isError || query.isPending}
          onClick={() => run.mutate()}
          className="rounded-full bg-primary px-4 py-2 text-xs text-primary-foreground disabled:opacity-50"
        >
          {run.isPending ? "Preparing…" : "Prepare paid delivery tasks"}
        </button>
        <Link to="/console/brain" className="text-xs underline">
          Open delivery task registry
        </Link>
        <Link to="/console/pipeline" className="text-xs underline">
          Open client projects
        </Link>
      </div>
      {query.isPending && <p role="status">Loading jobs…</p>}
      {query.isError && (
        <p role="alert" className="text-sm text-destructive">
          {query.error.message}
        </p>
      )}
      {run.isError && (
        <p role="alert" className="text-sm text-destructive">
          {run.error.message}
        </p>
      )}
      {run.data && (
        <p role="status" className="text-sm">
          {run.data.prepared} tasks prepared; {run.data.failed} jobs require review.
        </p>
      )}
      {query.data?.length === 0 && (
        <p className="text-xs text-muted-foreground">No paid delivery jobs recorded.</p>
      )}
      {query.data?.map((j) => (
        <div key={j.id} className="rounded-lg border border-border p-2 text-xs">
          <strong>
            {j.kind === "onboarding.start" ? "Client onboarding" : "Recurring production"}
          </strong>
          <p>
            {j.prepared ? "Owner task prepared" : j.status} · {j.attempts} attempts ·{" "}
            {new Date(j.createdAt).toLocaleString()}
          </p>
          {j.error && <p className="text-destructive">{j.error}</p>}
        </div>
      ))}
    </section>
  );
}
