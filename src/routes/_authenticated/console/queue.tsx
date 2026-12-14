import { PaidDeliveryPanel } from "@/components/console/PaidDeliveryPanel";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { Check, Edit3, RefreshCw, SkipForward, Sparkles } from "lucide-react";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import { supabase } from "@/integrations/supabase/client";
import {
  approveQueueMessageFn,
  editDraftMessageFn,
  listQueueFn,
  regenerateQueueDemoFn,
  retryFailedJobFn,
  runDailyPlannerFn,
  skipQueueMessageFn,
} from "@/lib/console.functions";
import type { QueueItemView } from "@/lib/console-queue.server";

export const Route = createFileRoute("/_authenticated/console/queue")({
  component: ApprovalQueuePage,
});

function ApprovalQueuePage() {
  const qc = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [subjectDraft, setSubjectDraft] = useState("");
  const [bodyDraft, setBodyDraft] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);

  const queueQuery = useQuery({
    queryKey: ["console-queue"],
    queryFn: async () => {
      const headers = await getConsoleAuthHeaders();
      return listQueueFn({ headers });
    },
  });

  const items = queueQuery.data?.items ?? [];
  const active: QueueItemView | undefined =
    items.find((i) => i.messageId === selectedId) ?? items[0];

  useEffect(() => {
    if (active) {
      setSubjectDraft(active.subject);
      setBodyDraft(active.body);
      setEditing(false);
    }
  }, [active]);

  const invalidate = useCallback(async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["console-queue"] }),
      qc.invalidateQueries({ queryKey: ["console-header"] }),
    ]);
  }, [qc]);

  useEffect(() => {
    const channel = supabase
      .channel("console-queue-realtime")
      .on("postgres_changes", { event: "*", schema: "public", table: "messages" }, () => {
        void invalidate();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "demos" }, () => {
        void invalidate();
      })
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [invalidate]);

  const approveMut = useMutation({
    mutationFn: async (messageId: string) => {
      const headers = await getConsoleAuthHeaders();
      return approveQueueMessageFn({ data: { messageId }, headers });
    },
    onSuccess: async (res) => {
      setFeedback(
        res.sent ? "Provider accepted the message." : `Guardrail/Send refused: ${res.reason}`,
      );
      await invalidate();
    },
  });

  const editMut = useMutation({
    mutationFn: async (input: { messageId: string; subject: string; body: string }) => {
      const headers = await getConsoleAuthHeaders();
      return editDraftMessageFn({ data: input, headers });
    },
    onSuccess: async () => {
      setEditing(false);
      setFeedback("Draft saved.");
      await invalidate();
    },
  });

  const skipMut = useMutation({
    mutationFn: async (messageId: string) => {
      const headers = await getConsoleAuthHeaders();
      return skipQueueMessageFn({ data: { messageId }, headers });
    },
    onSuccess: async () => {
      setFeedback("Skipped. Prospect returned to qualified.");
      await invalidate();
    },
  });

  const regenMut = useMutation({
    mutationFn: async (messageId: string) => {
      const headers = await getConsoleAuthHeaders();
      return regenerateQueueDemoFn({ data: { messageId }, headers });
    },
    onSuccess: async () => {
      setFeedback("Demo regeneration queued.");
      await invalidate();
    },
  });

  const plannerMut = useMutation({
    mutationFn: async () => {
      const headers = await getConsoleAuthHeaders();
      return runDailyPlannerFn({ headers });
    },
    onSuccess: async (res) => {
      setFeedback(`Daily planner queued ${res.queuedCount} demos.`);
      await invalidate();
    },
  });

  const retryJobMut = useMutation({
    mutationFn: async (jobId: string) => {
      const headers = await getConsoleAuthHeaders();
      return retryFailedJobFn({ data: { jobId }, headers });
    },
    onSuccess: async (res) => {
      setFeedback(`Retried job (${res.newJobId}).`);
      await invalidate();
    },
  });

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (!active || editing) return;
      const tag = e.target instanceof HTMLElement ? e.target.tagName : "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const key = e.key.toLowerCase();
      if (key === "a") {
        e.preventDefault();
        if (
          !approveMut.isPending &&
          window.confirm("Approve this message and send it through the configured provider?")
        )
          approveMut.mutate(active.messageId);
      } else if (key === "r") {
        e.preventDefault();
        regenMut.mutate(active.messageId);
      } else if (key === "s") {
        e.preventDefault();
        skipMut.mutate(active.messageId);
      } else if (key === "e") {
        e.preventDefault();
        setEditing(true);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active, editing, approveMut, regenMut, skipMut]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl">Approval Queue</h2>
          <p className="text-xs text-muted-foreground">
            Shortcuts: <kbd className="rounded bg-card px-1.5 py-0.5">A</kbd> Approve ·{" "}
            <kbd className="rounded bg-card px-1.5 py-0.5">E</kbd> Edit ·{" "}
            <kbd className="rounded bg-card px-1.5 py-0.5">R</kbd> Regenerate ·{" "}
            <kbd className="rounded bg-card px-1.5 py-0.5">S</kbd> Skip
          </p>
        </div>
        <button
          type="button"
          onClick={() => plannerMut.mutate()}
          disabled={plannerMut.isPending}
          className="inline-flex items-center gap-2 rounded-full border border-primary px-4 py-2 text-xs font-bold uppercase tracking-wider text-primary hover:bg-primary hover:text-primary-foreground"
        >
          <Sparkles className="size-3.5" />
          {plannerMut.isPending ? "Planning…" : "Run Daily Quota Planner"}
        </button>
      </div>

      {feedback && (
        <div className="rounded-xl border border-primary/50 bg-card px-4 py-3 text-sm">
          {feedback}
        </div>
      )}

      <PaidDeliveryPanel />
      {approveMut.isError && (
        <p role="alert" className="text-sm text-destructive">
          {approveMut.error.message}
        </p>
      )}
      {retryJobMut.isError && (
        <p role="alert" className="text-sm text-destructive">
          {retryJobMut.error.message}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        Sending requires a configured physical business address, verified HTTPS unsubscribe
        mechanism and workspace-specific provider connection. Uncertain sends require
        reconciliation.
      </p>
      {queueQuery.isError && (
        <p role="alert" className="text-sm text-destructive">
          {queueQuery.error.message}
        </p>
      )}
      {items.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-12 text-center">
          <p className="font-display text-2xl">No outreach drafts waiting.</p>
          <p className="mt-2 text-sm text-muted-foreground">
            No draft demos are currently waiting for approval.
          </p>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[260px_1fr_1fr]">
          <div className="space-y-2 rounded-2xl border border-border bg-card p-3">
            {items.map((item) => {
              const selected = active?.messageId === item.messageId;
              return (
                <button
                  key={item.messageId}
                  type="button"
                  onClick={() => setSelectedId(item.messageId)}
                  className={`w-full rounded-xl border p-3 text-left transition ${
                    selected
                      ? "border-primary bg-primary/10"
                      : "border-border hover:border-primary/50"
                  }`}
                >
                  <p className="font-medium">{item.companyName}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {item.segment} · Score {item.totalScore ?? "—"}/15
                  </p>
                </button>
              );
            })}
          </div>

          {active && (
            <>
              <div className="rounded-2xl border border-border bg-card p-4">
                <p className="eyebrow">— Spec Demo Preview</p>
                <div className="mt-3 aspect-video overflow-hidden rounded-xl border border-border bg-background flex items-center justify-center">
                  {active.demoSignedUrl ? (
                    <video
                      src={active.demoSignedUrl}
                      controls
                      className="size-full object-contain"
                    />
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      Demo asset pending or no video attached ({active.demoKind ?? "spec_ad"})
                    </p>
                  )}
                </div>
                <div className="mt-4 space-y-1 text-xs text-muted-foreground">
                  <p>
                    <strong>Source:</strong>{" "}
                    <a
                      href={active.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-primary underline"
                    >
                      {active.domain}
                    </a>
                  </p>
                  {active.rationale && (
                    <p>
                      <strong>Qualification:</strong> {active.rationale}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-col justify-between rounded-2xl border border-border bg-card p-4">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <p className="eyebrow">— Draft Message ({active.channelEmail})</p>
                    <button
                      type="button"
                      onClick={() => setEditing((v) => !v)}
                      className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                    >
                      <Edit3 className="size-3.5" /> {editing ? "Cancel" : "Edit"}
                    </button>
                  </div>

                  {editing ? (
                    <div className="space-y-3">
                      <input
                        value={subjectDraft}
                        onChange={(e) => setSubjectDraft(e.target.value)}
                        className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm"
                        placeholder="Subject"
                      />
                      <textarea
                        rows={7}
                        value={bodyDraft}
                        onChange={(e) => setBodyDraft(e.target.value)}
                        className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          editMut.mutate({
                            messageId: active.messageId,
                            subject: subjectDraft,
                            body: bodyDraft,
                          })
                        }
                        className="rounded-full bg-primary px-4 py-2 text-xs font-bold uppercase tracking-wider text-primary-foreground"
                      >
                        Save Draft
                      </button>
                    </div>
                  ) : (
                    <>
                      <p className="text-sm font-semibold">{active.subject}</p>
                      <pre className="whitespace-pre-wrap font-sans text-sm text-foreground/90">
                        {active.body}
                      </pre>
                      <pre className="whitespace-pre-wrap border-t border-border pt-2 font-mono text-[11px] text-muted-foreground">
                        {active.footerPreview}
                      </pre>
                    </>
                  )}
                </div>

                <div className="mt-6 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={approveMut.isPending}
                    onClick={() => {
                      if (
                        window.confirm(
                          "Approve this message and send it through the configured provider?",
                        )
                      )
                        approveMut.mutate(active.messageId);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full bg-primary px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-primary-foreground shadow-glow hover:bg-primary-glow"
                  >
                    <Check className="size-3.5" /> Approve & Send (A)
                  </button>
                  <button
                    type="button"
                    disabled={regenMut.isPending}
                    onClick={() => regenMut.mutate(active.messageId)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border px-4 py-2.5 text-xs font-bold uppercase tracking-wider hover:border-primary"
                  >
                    <RefreshCw className="size-3.5" /> Regen (R)
                  </button>
                  <button
                    type="button"
                    disabled={skipMut.isPending}
                    onClick={() => skipMut.mutate(active.messageId)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border px-4 py-2.5 text-xs font-bold uppercase tracking-wider hover:border-destructive"
                  >
                    <SkipForward className="size-3.5" /> Skip (S)
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {(queueQuery.data?.failedJobs.length ?? 0) > 0 && (
        <div className="rounded-2xl border border-destructive/50 bg-card p-5 space-y-3">
          <p className="eyebrow text-destructive">— Failed Background Jobs</p>
          <div className="space-y-2">
            {queueQuery.data?.failedJobs.map((job) => (
              <div
                key={job.id}
                className="flex items-center justify-between rounded-xl border border-border bg-background px-4 py-2.5 text-xs"
              >
                <div>
                  <strong>{job.kind}</strong> · attempts: {job.attempts}
                  {job.last_error && (
                    <span className="ml-2 text-muted-foreground">({job.last_error})</span>
                  )}
                </div>
                <button
                  type="button"
                  disabled={retryJobMut.isPending}
                  onClick={() => retryJobMut.mutate(job.id)}
                  className="rounded-full border border-primary px-3 py-1 font-bold uppercase text-primary"
                >
                  Retry
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
