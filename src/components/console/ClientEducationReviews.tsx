import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  listClientEducationReviewsFn,
  reviewClientEducationFn,
} from "@/lib/client-education.functions";

export function ClientEducationReviews() {
  const qc = useQueryClient();
  const key = ["client-education-reviews"];
  const q = useQuery({
    queryKey: key,
    queryFn: async () => listClientEducationReviewsFn({ headers: await getConsoleAuthHeaders() }),
  });
  const review = useMutation({
    mutationFn: async (data: {
      agentId: string;
      revisionId: string;
      decision: "approved" | "rejected";
    }) => reviewClientEducationFn({ data, headers: await getConsoleAuthHeaders() }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  });
  return (
    <section className="space-y-3 rounded-xl border border-border p-4">
      <h3 className="font-display text-xl">Client knowledge reviews</h3>
      <p className="text-xs text-muted-foreground">
        Review the full replacement, including prices, commercial terms and shipping facts. Approval
        changes only this assistant's knowledge, not its tools or spending authority.
      </p>
      {q.isPending && <p className="text-xs">Checking submissions…</p>}
      {q.data?.length === 0 && <p className="text-xs">No pending business briefs.</p>}
      {(q.error || review.error) && (
        <p role="alert" className="text-xs text-destructive">
          {(q.error || review.error)?.message}
        </p>
      )}
      {q.data?.map((r) => (
        <details key={r.id} className="space-y-3 rounded-lg border border-border p-3">
          <summary className="cursor-pointer font-semibold text-sm">
            {r.name} · submitted {new Date(r.created_at).toLocaleDateString()}
          </summary>
          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <p className="font-medium text-xs">Current version {r.version}</p>
              <p className="whitespace-pre-wrap break-words text-xs">{r.current}</p>
            </div>
            <div>
              <p className="font-medium text-xs">Proposed replacement</p>
              <p className="whitespace-pre-wrap break-words text-xs">{r.proposed_knowledge}</p>
            </div>
          </div>
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              review.mutate({ agentId: r.agent_id, revisionId: r.id, decision: "approved" });
            }}
          >
            <label className="flex gap-2 text-xs">
              <input type="checkbox" required />I verified these facts and approve replacing the
              current knowledge.
            </label>
            <button
              type="submit"
              disabled={review.isPending || r.version !== r.base_version}
              className="rounded-full bg-primary px-4 py-2 text-xs text-primary-foreground"
            >
              Approve knowledge
            </button>
            <button
              type="button"
              disabled={review.isPending}
              onClick={() =>
                review.mutate({ agentId: r.agent_id, revisionId: r.id, decision: "rejected" })
              }
              className="ml-3 text-xs text-destructive underline"
            >
              Reject submission
            </button>
          </form>
        </details>
      ))}
    </section>
  );
}
