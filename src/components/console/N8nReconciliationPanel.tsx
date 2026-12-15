import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import { listN8nHoldsFn, reconcileN8nCostFn } from "@/lib/n8n-reconciliation.functions";
import { formatUsdFromCents } from "@/domain/pricing";

export function N8nReconciliationPanel() {
  const qc = useQueryClient();
  const key = ["n8n-cost-holds"];
  const q = useQuery({
    queryKey: key,
    queryFn: async () => listN8nHoldsFn({ headers: await getConsoleAuthHeaders() }),
    refetchInterval: 60000,
  });
  const reconcile = useMutation({
    mutationFn: async (data: { jobId: string; actualCents: number; evidence: string }) =>
      reconcileN8nCostFn({
        data: { ...data, verified: true },
        headers: await getConsoleAuthHeaders(),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: key });
      await qc.invalidateQueries({ queryKey: ["trinity-operational-health"] });
    },
  });
  return (
    <details className="space-y-3 rounded-xl border border-border p-3">
      <summary className="cursor-pointer text-sm font-semibold">
        n8n · Review reserved costs
      </summary>
      <p className="text-xs text-muted-foreground">
        Reserved costs remain unavailable until you confirm final billing and that the workflow
        cannot incur more charges. This records your reviewed cost, not a provider-verified invoice.
      </p>
      {q.isPending && <p className="text-xs">Checking financial records…</p>}
      {q.data?.length === 0 && <p className="text-xs">No outstanding n8n holds.</p>}
      {(q.error || reconcile.error) && (
        <p role="alert" className="text-xs text-destructive">
          {(q.error || reconcile.error)?.message}
        </p>
      )}
      {reconcile.isSuccess && (
        <p role="status" className="text-xs text-primary">
          Charge recorded. The shared budget has been updated.
        </p>
      )}
      {q.data?.map((hold) => (
        <form
          key={hold.job_id}
          className="space-y-2 rounded-lg border border-border p-3 text-xs"
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const amount = form.get("actual");
            const evidence = form.get("evidence");
            if (
              typeof amount === "string" &&
              amount !== "" &&
              typeof evidence === "string" &&
              form.get("verified") === "on"
            )
              reconcile.mutate({ jobId: hold.job_id, actualCents: Number(amount), evidence });
          }}
        >
          <p className="font-semibold">
            {hold.jobs.kind} · {hold.jobs.status}
          </p>
          <p className="text-primary">{formatUsdFromCents(hold.reserved_cents)} reserved</p>
          <p className="break-all text-muted-foreground">
            Job {hold.job_id} · Attempt {hold.attempt}
          </p>
          {["succeeded", "failed"].includes(hold.jobs.status) ? (
            <>
              <label className="block">
                Final total charge (US cents)
                <input
                  name="actual"
                  type="number"
                  min={0}
                  max={100000000}
                  step={1}
                  required
                  className="mt-1 block w-full rounded border border-border bg-background p-2"
                />
              </label>
              <label className="block">
                Billing reference and review evidence (no secrets)
                <textarea
                  name="evidence"
                  minLength={10}
                  maxLength={1000}
                  required
                  className="mt-1 block w-full rounded border border-border bg-background p-2"
                />
              </label>
              <label className="flex gap-2">
                <input name="verified" type="checkbox" required />I checked final provider billing
                and confirmed no further costs can be incurred by this job.
              </label>
              <button
                type="submit"
                disabled={reconcile.isPending}
                className="rounded-full border border-primary px-3 py-2 text-primary"
              >
                Record final charge
              </button>
            </>
          ) : (
            <p className="text-muted-foreground">
              Waiting for a terminal job state. The reservation cannot be released here.
            </p>
          )}
        </form>
      ))}
      {q.data?.length === 50 && (
        <p className="text-xs text-muted-foreground">
          Showing the first 50 outstanding holds. Resolve reviewed entries to load more.
        </p>
      )}
    </details>
  );
}
