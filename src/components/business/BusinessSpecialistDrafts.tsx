import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, Sparkles } from "lucide-react";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  listCustomerSpecialistDraftsFn,
  prepareCustomerSpecialistDraftFn,
} from "@/lib/customer-specialist-draft.functions";
import type { CustomerBusinessTask } from "@/domain/customer-business";

export function BusinessSpecialistDrafts({
  tasks,
  profileId,
  canSend,
}: {
  tasks: CustomerBusinessTask[];
  profileId: string;
  canSend: boolean;
}) {
  const qc = useQueryClient();
  const key = ["customer-specialist-drafts", profileId];
  const query = useQuery({
    queryKey: key,
    queryFn: async () => listCustomerSpecialistDraftsFn({ headers: await getConsoleAuthHeaders() }),
  });
  const prepare = useMutation({
    mutationFn: async (taskId: string) =>
      prepareCustomerSpecialistDraftFn({
        data: { taskId },
        headers: await getConsoleAuthHeaders(),
      }),
    onSettled: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: key }),
        qc.invalidateQueries({ queryKey: ["business-assistant-access"] }),
        qc.invalidateQueries({ queryKey: ["customer-business-os"] }),
      ]);
    },
  });
  const candidates = tasks
    .filter(
      (task) =>
        task.actionType === "internal_task" &&
        ["open", "in_progress"].includes(task.status) &&
        !query.data?.some((draft) => draft.taskId === task.id),
    )
    .slice(0, 5);
  return (
    <section className="rounded-3xl border border-border bg-card p-6 md:p-8">
      <p className="eyebrow flex items-center gap-2">
        <Sparkles className="size-4 text-primary" /> Your specialist workforce
      </p>
      <h2 className="mt-3 font-display text-3xl md:text-4xl">Work, not just advice.</h2>
      <p className="mt-3 text-sm text-muted-foreground">
        Ask the right specialist to produce a reviewable internal deliverable from an existing
        priority. Each draft uses one MUSE request attempt. Nothing is sent or published.
      </p>
      {query.isError && (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {query.error.message}
        </p>
      )}
      {query.isPending && (
        <p role="status" className="mt-4 text-sm text-muted-foreground">
          Checking specialist work…
        </p>
      )}
      <div className="mt-5 space-y-3">
        {candidates.map((task) => (
          <article
            key={task.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-background p-4"
          >
            <div>
              <p className="text-sm font-semibold">{task.title}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {task.department.replaceAll("_", " ")}
              </p>
            </div>
            <button
              type="button"
              disabled={!canSend || query.isPending || query.isError || prepare.isPending}
              onClick={() => prepare.mutate(task.id)}
              className="rounded-full bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50"
            >
              {prepare.isPending && prepare.variables === task.id
                ? "Preparing…"
                : "Prepare the draft"}
            </button>
          </article>
        ))}
        {query.data?.map((draft) => (
          <details key={draft.taskId} className="rounded-xl border border-border bg-background p-4">
            <summary className="cursor-pointer text-sm font-semibold">
              <FileText className="mr-2 inline size-4 text-primary" />
              {tasks.find((task) => task.id === draft.taskId)?.title ??
                "Saved specialist draft"} ·{" "}
              {draft.status === "ready" ? "Ready for review" : "Outcome pending verification"}
            </summary>
            {draft.content ? (
              <p className="mt-4 whitespace-pre-wrap text-sm leading-6">{draft.content}</p>
            ) : (
              <p className="mt-4 text-xs text-muted-foreground">
                The output is not confirmed. Contact support if this status persists; Trinity will
                not automatically duplicate the request.
              </p>
            )}
          </details>
        ))}
        {!query.isPending && !query.isError && !candidates.length && !query.data?.length && (
          <p className="text-sm text-muted-foreground">
            No internal priorities are ready for drafting yet.
          </p>
        )}
      </div>
      {prepare.isError && (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {prepare.error.message}
        </p>
      )}
    </section>
  );
}
