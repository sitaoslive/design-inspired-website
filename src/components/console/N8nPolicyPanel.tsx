import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import { getN8nPoliciesFn, saveN8nPolicyFn } from "@/lib/n8n-policy.functions";
import { n8nPolicyKind, type N8nPolicyInput } from "@/domain/n8n-reviewed-policy";
import { formatUsdFromCents } from "@/domain/pricing";

export function N8nPolicyPanel() {
  const qc = useQueryClient();
  const key = ["n8n-reviewed-policies"];
  const q = useQuery({
    queryKey: key,
    queryFn: async () => getN8nPoliciesFn({ headers: await getConsoleAuthHeaders() }),
  });
  const save = useMutation({
    mutationFn: async (data: N8nPolicyInput) =>
      saveN8nPolicyFn({ data, headers: await getConsoleAuthHeaders() }),
    onSettled: async () => {
      await qc.invalidateQueries({ queryKey: key });
      await qc.invalidateQueries({ queryKey: ["trinity-operational-health"] });
    },
  });
  return (
    <details className="space-y-3 rounded-xl border border-border p-3">
      <summary className="cursor-pointer text-sm font-semibold">
        n8n · Approved workflow costs
      </summary>
      <p className="text-xs text-muted-foreground">
        Set a reviewed maximum total cost for each workflow. An approved policy is necessary but not
        sufficient for dispatch. Aggregate budgets and deployment authorization also apply.
      </p>
      {q.isPending && <p className="text-xs">Loading current policies…</p>}
      {(q.error || save.error) && (
        <p role="alert" className="text-xs text-destructive">
          {(q.error || save.error)?.message}
        </p>
      )}
      {save.isSuccess && (
        <p role="status" className="text-xs text-primary">
          Reviewed policy saved.
        </p>
      )}
      {q.data && (
        <>
          <p className="text-xs">
            {q.data.dispatchConfigured
              ? "Dispatch configuration present; external workflow execution is not verified."
              : "External dispatch disabled or configuration incomplete."}
          </p>
          {n8nPolicyKind.options.map((kind) => {
            const policy = q.data?.policies.find((row) => row.kind === kind);
            return (
              <form
                key={kind + ":" + (policy?.revision ?? 0)}
                className="space-y-2 rounded-lg border border-border p-3 text-xs"
                onSubmit={(event) => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  const amount = form.get("amount");
                  const evidence = form.get("evidence");
                  if (
                    typeof amount === "string" &&
                    amount !== "" &&
                    typeof evidence === "string" &&
                    form.get("reviewed") === "on"
                  )
                    save.mutate({
                      kind,
                      revision: policy?.revision ?? 0,
                      enabled: form.get("enabled") === "on",
                      maxCostCents: Number(amount),
                      evidence,
                      reviewed: true,
                    });
                }}
              >
                <div className="flex flex-wrap justify-between gap-2">
                  <p className="font-semibold">{kind}</p>
                  <span className="text-muted-foreground">
                    {policy ? (policy.enabled ? "Approved" : "Disabled") : "Not configured"}
                  </span>
                </div>
                {policy && (
                  <p className="text-primary">
                    {formatUsdFromCents(policy.max_cost_cents)} maximum · revision {policy.revision}
                  </p>
                )}
                <label className="block">
                  Maximum charge (US cents)
                  <input
                    name="amount"
                    type="number"
                    min={1}
                    max={1000000}
                    step={1}
                    defaultValue={policy?.max_cost_cents}
                    required
                    className="mt-1 block w-full rounded border border-border bg-background p-2"
                  />
                </label>
                <label className="block">
                  Workflow revision, cost calculation and review evidence
                  <textarea
                    name="evidence"
                    minLength={10}
                    maxLength={1000}
                    defaultValue={policy?.review_evidence ?? ""}
                    required
                    className="mt-1 block w-full rounded border border-border bg-background p-2"
                  />
                </label>
                <label className="flex gap-2">
                  <input name="enabled" type="checkbox" defaultChecked={policy?.enabled ?? false} />
                  Permit this workflow within the reviewed cost ceiling
                </label>
                <label className="flex gap-2">
                  <input name="reviewed" type="checkbox" required />I reviewed the workflow and its
                  maximum total provider cost. This does not start a job.
                </label>
                <button
                  type="submit"
                  disabled={save.isPending || q.isFetching}
                  className="rounded-full border border-primary px-3 py-2 text-primary"
                >
                  Save reviewed policy
                </button>
              </form>
            );
          })}
        </>
      )}
    </details>
  );
}
