import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { clientBriefSchema, educationSections } from "@/domain/client-education";
import { getClientEducationFn, submitClientEducationFn } from "@/lib/client-education.functions";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import type { z } from "zod";

function BriefForm({ id, version }: { id: string; version: number }) {
  const qc = useQueryClient();
  const [error, setError] = useState("");
  const submit = useMutation({
    mutationFn: async (brief: z.infer<typeof clientBriefSchema>) =>
      submitClientEducationFn({
        data: { id, version, brief },
        headers: await getConsoleAuthHeaders(),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["client-education"] }),
  });
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        const parsed = clientBriefSchema.safeParse(
          Object.fromEntries(new FormData(e.currentTarget)),
        );
        if (!parsed.success) {
          setError("Provide at least one substantive fact and keep each section within the limit.");
          return;
        }
        setError("");
        submit.mutate(parsed.data);
      }}
    >
      <p className="text-xs text-muted-foreground">
        This is a complete proposed replacement for the approved business brief. Include existing
        facts you wish to retain. Leave unknown details blank. Never include passwords, customer
        payment details or API keys.
      </p>
      {educationSections.map(([key, label]) => (
        <label key={key} className="block text-sm font-medium">
          {label}
          <textarea
            name={key}
            rows={3}
            maxLength={1400}
            className="mt-1 block w-full rounded-lg border border-border bg-background p-3 text-sm"
          />
        </label>
      ))}
      <label className="flex gap-2 text-xs">
        <input type="checkbox" required />I confirm I may share these business facts for AI
        processing and administrator review.
      </label>
      <button
        type="submit"
        disabled={submit.isPending}
        className="rounded-full bg-primary px-4 py-2 text-sm text-primary-foreground"
      >
        Submit business knowledge for review
      </button>
      {(error || submit.error) && (
        <p role="alert" className="text-xs text-destructive">
          {error || submit.error?.message}
        </p>
      )}
    </form>
  );
}
export function ClientEducationPanel() {
  const q = useQuery({
    queryKey: ["client-education"],
    queryFn: async () => getClientEducationFn({ headers: await getConsoleAuthHeaders() }),
  });
  return (
    <section className="space-y-3 rounded-xl border border-border p-4">
      <h2 className="font-display text-2xl">Teach your AI</h2>
      <p className="text-sm text-muted-foreground">
        Your administrator reviews changes before they become part of your assistant's knowledge.
        This does not activate external actions.
      </p>
      {q.isPending && (
        <p role="status" className="text-sm">
          Checking your business profile…
        </p>
      )}
      {q.error && (
        <p role="alert" className="text-sm text-destructive">
          {q.error.message}
        </p>
      )}
      {q.data?.length === 0 && (
        <p className="text-sm">
          Your administrator must prepare your private business profile first.
        </p>
      )}
      {q.data?.map((a) => (
        <article key={a.id} className="space-y-3 rounded-lg border border-border p-3">
          <h3 className="font-semibold">
            {a.name} · version {a.version}
          </h3>
          <details>
            <summary className="cursor-pointer text-sm">Current approved business facts</summary>
            <p className="mt-2 whitespace-pre-wrap break-words text-xs">{a.approvedKnowledge}</p>
          </details>
          {a.latest && (
            <details>
              <summary className="cursor-pointer text-sm">
                Latest submission · {a.latest.state}
              </summary>
              <p className="mt-2 whitespace-pre-wrap break-words text-xs">
                {a.latest.proposed_knowledge}
              </p>
            </details>
          )}
          {a.latest?.state === "pending" ? (
            <p className="text-sm text-primary">
              Submitted. Your administrator will review this version.
            </p>
          ) : (
            <details>
              <summary className="cursor-pointer font-semibold text-primary">
                Update business facts
              </summary>
              <div className="mt-3">
                <BriefForm key={a.version} id={a.id} version={a.version} />
              </div>
            </details>
          )}
        </article>
      ))}
    </section>
  );
}
