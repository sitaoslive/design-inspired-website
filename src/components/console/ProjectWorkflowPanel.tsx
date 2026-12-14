import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  listProjectWorkflowFn,
  completeProjectWorkflowStepFn,
} from "@/lib/service-factory.functions";
export function ProjectWorkflowPanel({ projectId }: { projectId: string }) {
  const qc = useQueryClient(),
    key = ["project-workflow", projectId];
  const q = useQuery({
    queryKey: key,
    queryFn: async () =>
      listProjectWorkflowFn({ headers: await getConsoleAuthHeaders(), data: { projectId } }),
  });
  const [stepId, setStepId] = useState(""),
    [note, setNote] = useState("");
  const save = useMutation({
    mutationFn: async () =>
      completeProjectWorkflowStepFn({
        headers: await getConsoleAuthHeaders(),
        data: { stepId, note },
      }),
    onSuccess: async () => {
      setStepId("");
      setNote("");
      await qc.invalidateQueries({ queryKey: key });
    },
  });
  const steps = q.data?.steps ?? [],
    done = steps.filter((s) => s.status === "completed").length,
    editable = ["in_production", "revision"].includes(q.data?.status ?? "");
  return (
    <section className="border-t border-border pt-3 space-y-3">
      <h4 className="font-semibold text-sm">Agreed production workflow</h4>
      {q.isPending && <p>Loading production steps…</p>}
      {q.isError && (
        <p role="alert" className="text-destructive">
          {q.error.message}
        </p>
      )}
      {q.data && !steps.length && (
        <p className="text-muted-foreground">
          No saved recipe steps yet. Steps are created when the client brief is accepted, using the
          original agreed service recipe.
        </p>
      )}
      {!!steps.length && (
        <p>
          {done}/{steps.length} steps completed ·{" "}
          {steps.filter((s) => s.status !== "completed").reduce((a, s) => a + s.minutes, 0)}{" "}
          estimated minutes remaining
        </p>
      )}
      {steps.map((s, i) => (
        <div key={s.id} className="rounded-lg border border-border p-3 space-y-1">
          <p className="font-semibold">
            {s.number}. {s.title} · {s.status}
          </p>
          <p>
            {s.role} · {s.minutes} min
          </p>
          <p className="whitespace-pre-wrap">{s.instructions}</p>
          {s.requiredFile && <p>Required file: {s.requiredFile}</p>}
          {s.evidence && <p className="whitespace-pre-wrap">Recorded evidence: {s.evidence}</p>}
          {editable && (
            <button
              type="button"
              disabled={save.isPending || steps.slice(0, i).some((p) => p.status !== "completed")}
              onClick={() => {
                setStepId(s.id);
                setNote(s.evidence);
              }}
              className="underline text-primary"
            >
              {s.status === "completed" ? "Review again / update evidence" : "Record completion"}
            </button>
          )}
          {stepId === s.id && (
            <div className="space-y-2">
              <textarea
                aria-label="Completion evidence"
                rows={3}
                value={note}
                maxLength={2000}
                onChange={(e) => setNote(e.target.value)}
                className="w-full rounded border border-border bg-background p-2"
              />
              <button
                type="button"
                disabled={!note.trim() || save.isPending}
                onClick={() => save.mutate()}
                className="rounded-full bg-primary px-3 py-2 text-primary-foreground"
              >
                Confirm reviewed completion
              </button>
              <button
                type="button"
                onClick={() => setStepId("")}
                disabled={save.isPending}
                className="ml-2 underline"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      ))}
      {save.isError && (
        <p role="alert" className="text-destructive">
          {save.error.message}
        </p>
      )}
      <p className="text-muted-foreground">
        Client release is blocked until every agreed step is complete and any linked file version is
        current.
      </p>
    </section>
  );
}
