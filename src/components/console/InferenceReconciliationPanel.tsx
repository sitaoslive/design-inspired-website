import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  listInferenceHoldsFn,
  reconcileInferenceFn,
} from "@/lib/inference-reconciliation.functions";

export function InferenceReconciliationPanel() {
  const qc = useQueryClient();
  const key = ["inference-holds"];
  const q = useQuery({
    queryKey: key,
    queryFn: async () => listInferenceHoldsFn({ headers: await getConsoleAuthHeaders() }),
    refetchInterval: 60000,
  });
  const reconcile = useMutation({
    mutationFn: async (data: { id: string; actualCents: number; evidence: string }) =>
      reconcileInferenceFn({ data, headers: await getConsoleAuthHeaders() }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: key });
      await qc.invalidateQueries({ queryKey: ["trinity-operational-health"] });
    },
  });
  return (
    <details className="rounded-xl border border-border p-3 space-y-3">
      <summary className="cursor-pointer font-semibold text-sm">
        Resolve uncertain AI charges
      </summary>
      <p className="text-xs text-muted-foreground">
        Confirm the exact charge in your provider billing records. Do not estimate or release a hold
        simply because no result appeared. This records the charge and never retries the original
        action.
      </p>
      {q.data?.length === 0 && <p className="text-xs">No eligible uncertain inference holds.</p>}
      {(q.error || reconcile.error) && (
        <p role="alert" className="text-xs text-destructive">
          {(q.error || reconcile.error)?.message}
        </p>
      )}
      {q.data?.map((a) => (
        <form
          key={a.id}
          className="space-y-2 rounded-lg border border-border p-3 text-xs"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const actual = f.get("actual");
            const evidence = f.get("evidence");
            if (typeof actual === "string" && actual !== "" && typeof evidence === "string")
              reconcile.mutate({ id: a.id, actualCents: Number(actual), evidence });
          }}
        >
          <p className="font-semibold">
            {a.provider} · {a.model_id}
          </p>
          <p>
            Reserved: ${(a.budget_reservations.reserved_cents / 100).toFixed(2)} ·{" "}
            {new Date(a.created_at).toLocaleString()}
          </p>
          <p className="break-all">Internal request: {a.request_id}</p>
          <label className="block">
            Confirmed charge (US cents)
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
            Provider billing reference and evidence (no credentials)
            <textarea
              name="evidence"
              minLength={10}
              maxLength={1000}
              required
              className="mt-1 block w-full rounded border border-border bg-background p-2"
            />
          </label>
          <label className="flex gap-2">
            <input type="checkbox" required />I verified this actual charge against provider
            billing, including zero if no charge was incurred.
          </label>
          <button
            type="submit"
            disabled={reconcile.isPending}
            className="rounded-full border border-primary px-3 py-2 text-primary"
          >
            Record and reconcile
          </button>
        </form>
      ))}
    </details>
  );
}
