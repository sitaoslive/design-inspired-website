import { useVisiblePoll } from "@/lib/use-visible-poll";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  getNexusExecutionDetailsFn,
  recoverNexusOutcomeFn,
  checkNexusProviderResultFn,
  resolveNexusProviderResultFn,
  resumeNexusRemainingFn,
} from "@/lib/trinity-assistant.functions";
import { formatUsdFromCents } from "@/domain/pricing";
export function NexusExecutionPanel({ graphId }: { graphId: string }) {
  const [open, setOpen] = useState(false);
  const qc = useQueryClient();
  const key = ["nexus-execution", graphId];
  const query = useQuery({
    queryKey: key,
    queryFn: async () =>
      getNexusExecutionDetailsFn({ headers: await getConsoleAuthHeaders(), data: { graphId } }),
    enabled: open,
  });
  const recover = useMutation({
    mutationFn: async () =>
      recoverNexusOutcomeFn({ headers: await getConsoleAuthHeaders(), data: { graphId } }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: key }),
        qc.invalidateQueries({ queryKey: ["console-trinity"] }),
      ]);
    },
  });
  const poll = useMutation({
    mutationFn: async (nodeId: string) =>
      checkNexusProviderResultFn({
        headers: await getConsoleAuthHeaders(),
        data: { graphId, nodeId },
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  });
  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: key }),
      qc.invalidateQueries({ queryKey: ["console-trinity"] }),
    ]);
  };
  const resolve = useMutation({
    mutationFn: async (input: { nodeId: string; costCents: number; evidence: string }) =>
      resolveNexusProviderResultFn({
        headers: await getConsoleAuthHeaders(),
        data: { graphId, ...input },
      }),
    onSettled: refresh,
  });
  const resume = useMutation({
    mutationFn: async () =>
      resumeNexusRemainingFn({ headers: await getConsoleAuthHeaders(), data: { graphId } }),
    onSettled: refresh,
  });
  const [confirmResume, setConfirmResume] = useState(false);
  const d = query.data;
  const [autoCheck, setAutoCheck] = useState(false);
  const pending = d?.steps.find((s) => s.canPoll);
  useVisiblePoll(
    open && autoCheck && !!pending,
    async () => {
      if (pending && !poll.isPending && !resolve.isPending && !resume.isPending)
        await poll.mutateAsync(pending.id);
    },
    () => setAutoCheck(false),
  );
  return (
    <details
      onToggle={(e) => setOpen(e.currentTarget.open)}
      className="rounded-lg border border-border p-2 space-y-2"
    >
      <summary className="cursor-pointer font-medium">Steps &amp; recovery</summary>
      {open && (
        <>
          {query.isPending && <p role="status">Loading steps…</p>}
          {query.isError && (
            <p role="alert" className="text-destructive">
              {query.error.message}
            </p>
          )}
          {pending && (
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={autoCheck}
                onChange={(e) => setAutoCheck(e.target.checked)}
              />
              Automatically check saved provider requests while this panel is open
            </label>
          )}
          {d && (
            <>
              <p>Reserved budget: {formatUsdFromCents(d.reservedCents)}</p>
              {d.steps.map((s) => (
                <div key={s.id} className="border-t border-border pt-2 space-y-1">
                  <p className="font-medium">
                    {s.order}. {s.capability.replaceAll("_", " ")}
                  </p>
                  <p>
                    {s.status.replaceAll("_", " ")} · Est. {formatUsdFromCents(s.estimatedCents)}
                  </p>
                  <p>{s.description}</p>
                  {s.result && (
                    <p className="whitespace-pre-wrap break-words text-muted-foreground">
                      {s.result}
                    </p>
                  )}
                  {s.observation && (
                    <div>
                      <p>
                        Provider: {s.observation.providerStatus} ·{" "}
                        {s.observation.state.replaceAll("_", " ")}
                      </p>
                      {s.observation.resultUrl && (
                        <a
                          href={s.observation.resultUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-primary underline"
                        >
                          Open provider result (may expire)
                        </a>
                      )}
                    </div>
                  )}
                  {s.canResolve && (
                    <form
                      className="space-y-2 rounded-lg border border-border p-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const f = new FormData(e.currentTarget);
                        const evidence = f.get("evidence");
                        resolve.mutate({
                          nodeId: s.id,
                          costCents: Math.round(Number(f.get("cost")) * 100),
                          evidence: typeof evidence === "string" ? evidence : "",
                        });
                      }}
                    >
                      <p>
                        Confirm the actual billed amount from your provider statement. Enter zero
                        only if verified free.
                      </p>
                      <label className="block">
                        Billed USD
                        <input
                          required
                          name="cost"
                          type="number"
                          min={0}
                          max={1000000}
                          step=".01"
                          className="block w-full rounded border border-border bg-background p-2"
                        />
                      </label>
                      <label className="block">
                        Invoice or cost evidence reference
                        <input
                          required
                          name="evidence"
                          minLength={3}
                          maxLength={500}
                          className="block w-full rounded border border-border bg-background p-2"
                        />
                      </label>
                      <button
                        disabled={resolve.isPending}
                        className="rounded-full bg-primary px-3 py-1 text-primary-foreground"
                      >
                        Confirm result &amp; cost
                      </button>
                    </form>
                  )}
                  {s.canPoll && (
                    <button
                      type="button"
                      disabled={poll.isPending}
                      onClick={() => poll.mutate(s.id)}
                      className="rounded-full border px-3 py-1"
                    >
                      Check provider result
                    </button>
                  )}
                </div>
              ))}
              {d.canResume && (
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => setConfirmResume((v) => !v)}
                    className="rounded-full border border-primary px-3 py-1 text-primary"
                  >
                    Continue remaining steps
                  </button>
                  {confirmResume && (
                    <div>
                      <p>Only unexecuted steps will run. Approved provider work may incur costs.</p>
                      <button
                        type="button"
                        disabled={resume.isPending}
                        onClick={() => resume.mutate()}
                        className="underline text-primary"
                      >
                        Confirm continuation
                      </button>
                    </div>
                  )}
                </div>
              )}
              {d.canRecover && (
                <div className="space-y-2">
                  <p className="text-muted-foreground">
                    If execution stopped after all started steps saved their outcomes, recover the
                    saved result. This never reruns steps or calls a provider.
                  </p>
                  <button
                    type="button"
                    disabled={recover.isPending}
                    onClick={() => recover.mutate()}
                    className="rounded-full border border-primary px-3 py-1 text-primary"
                  >
                    Recover saved outcome
                  </button>
                </div>
              )}
              {["failed", "waiting_provider"].includes(d.status) && d.reservedCents > 0 && (
                <p className="text-muted-foreground">
                  Reservation retained until costs and provider results can be verified. Do not
                  submit again.
                </p>
              )}
            </>
          )}
          {resolve.isError && (
            <p role="alert" className="text-destructive">
              {resolve.error.message}
            </p>
          )}
          {resume.isError && (
            <p role="alert" className="text-destructive">
              {resume.error.message}
            </p>
          )}
          {resolve.isSuccess && <p role="status">{resolve.data.summary}</p>}
          {resume.isSuccess && <p role="status">{resume.data.summary}</p>}
          {poll.isError && (
            <p role="alert" className="text-destructive">
              {poll.error.message}
            </p>
          )}
          {recover.isError && (
            <p role="alert" className="text-destructive">
              {recover.error.message}
            </p>
          )}
          {recover.isSuccess && <p role="status">Saved outcome recovered.</p>}
          <button
            type="button"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
            className="underline"
          >
            Refresh steps
          </button>
        </>
      )}
    </details>
  );
}
