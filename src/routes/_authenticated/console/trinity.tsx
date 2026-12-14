import { ApifyResearchPanel } from "@/components/console/ApifyResearchPanel";
import { HqBrandPanel } from "@/components/console/HqBrandPanel";
import { AgencyReadinessPanel } from "@/components/console/AgencyReadinessPanel";
import { AgencyInboxPanel } from "@/components/console/AgencyInboxPanel";
import { QuickCommercePanel } from "@/components/console/QuickCommercePanel";
import { InstagramOperationsPanel } from "@/components/console/InstagramOperationsPanel";
import { MuseBusinessPanel } from "@/components/console/MuseBusinessPanel";
import { NexusExecutionPanel } from "@/components/console/NexusExecutionPanel";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import {
  decideTrinityRecommendationFn,
  refreshTrinityDecisionsFn,
} from "@/lib/trinity-decisions.functions";
import { Check, MessageSquarePlus, Send, ShieldAlert, Sparkles, X } from "lucide-react";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import { decideNexusGraphFn, getMuseStateFn, sendMuseMessageFn } from "@/lib/muse.functions";
import type { MuseInteractionMode } from "@/services/nexus.server";
import { formatUsdFromCents } from "@/domain/pricing";
import { MuseGmailPanel } from "@/components/console/MuseGmailPanel";

export const Route = createFileRoute("/_authenticated/console/trinity")({
  component: TrinityAssistantPage,
});

const quickObjectives = [
  { label: "Grow sales", prompt: "Prepare a measurable sales growth strategy for my business." },
  {
    label: "Plan a campaign",
    prompt: "Create a campaign strategy with offers, content and conversion metrics.",
  },
  { label: "Create an ad", prompt: "Plan a cinematic advertisement for my business." },
  {
    label: "Review my business",
    prompt: "Review business performance, risks and the highest-value next actions.",
  },
  {
    label: "Launch a digital product",
    prompt:
      "Design a low-ticket personalized digital product pilot with validation and delivery economics.",
  },
] as const;

function TrinityAssistantPage() {
  const qc = useQueryClient();
  const [selectedConvId, setSelectedConvId] = useState<string | undefined>(undefined);
  const [newThread, setNewThread] = useState(false);
  const [mode, setMode] = useState<MuseInteractionMode>("ASK");
  const [input, setInput] = useState("");

  const stateQuery = useQuery({
    queryKey: ["console-muse", selectedConvId],
    refetchInterval: 15_000,
    queryFn: async () => {
      const headers = await getConsoleAuthHeaders();
      return getMuseStateFn({
        data: selectedConvId ? { conversationId: selectedConvId } : undefined,
        headers,
      });
    },
  });

  const sendMut = useMutation({
    mutationFn: async () => {
      const headers = await getConsoleAuthHeaders();
      return sendMuseMessageFn({
        data: {
          mode,
          message: input,
          ...(!newThread && (selectedConvId ?? stateQuery.data?.activeConversationId)
            ? { conversationId: (selectedConvId ?? stateQuery.data?.activeConversationId)! }
            : {}),
        },
        headers,
      });
    },
    onSuccess: async (res) => {
      setInput("");
      setNewThread(false);
      setSelectedConvId(res.conversationId);
      await qc.invalidateQueries({ queryKey: ["console-muse"] });
    },
  });

  const decideMut = useMutation({
    mutationFn: async (vars: { graphId: string; decision: "approve" | "cancel" }) => {
      const headers = await getConsoleAuthHeaders();
      return decideNexusGraphFn({ data: vars, headers });
    },
    onSettled: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["console-muse"] }),
        qc.invalidateQueries({ queryKey: ["nexus-execution"] }),
      ]);
    },
  });

  function handleSend(e: FormEvent) {
    e.preventDefault();
    if (!input.trim()) return;
    sendMut.mutate();
  }

  const [outcomeNotes, setOutcomeNotes] = useState<Record<string, string>>({});
  const refreshMut = useMutation({
    mutationFn: async () => refreshTrinityDecisionsFn({ headers: await getConsoleAuthHeaders() }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["console-muse"] }),
  });
  const executiveMut = useMutation({
    mutationFn: async (data: {
      id: string;
      action: "approve" | "reject" | "complete" | "delegate";
      note: string;
    }) => decideTrinityRecommendationFn({ data, headers: await getConsoleAuthHeaders() }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["console-muse"] }),
  });
  const state = stateQuery.data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="eyebrow">— Personal Executive Assistant</p>
          <h2 className="mt-1 font-display text-3xl">
            TRINITY <span className="text-primary">× NEXUS</span>
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {(["ASK", "PLAN", "EXECUTE"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={`rounded-full border px-4 py-1.5 text-xs font-bold uppercase tracking-widest transition ${
                mode === m
                  ? "border-primary bg-primary text-primary-foreground shadow-glow"
                  : "border-border bg-card text-muted-foreground hover:border-primary"
              }`}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      <MuseBusinessPanel
        conversationId={
          newThread ? undefined : (selectedConvId ?? state?.activeConversationId ?? undefined)
        }
        disabled={sendMut.isPending || stateQuery.isError}
        onConversation={(id) => {
          setNewThread(false);
          setSelectedConvId(id);
        }}
      />

      <section className="rounded-2xl border border-primary/25 bg-card p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="eyebrow">— Executive intelligence</p>
            <h3 className="mt-1 text-lg font-semibold">TRINITY proactive decisions</h3>
          </div>
          <span className="rounded-full border border-primary/30 px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-primary">
            Evidence-led · Owner controlled
          </span>
        </div>
        <div className="mb-4 flex items-center gap-3">
          <button
            type="button"
            disabled={refreshMut.isPending}
            onClick={() => refreshMut.mutate()}
            className="rounded-full border border-primary/40 px-4 py-2 text-xs font-bold text-primary"
          >
            {refreshMut.isPending ? "Reviewing…" : "Run executive review"}
          </button>
          <span className="text-xs text-muted-foreground">
            Approval records your decision; it does not send or purchase anything.
          </span>
        </div>
        {(refreshMut.isError || executiveMut.isError) && (
          <p role="alert" className="mb-3 text-xs text-destructive">
            {refreshMut.error?.message ?? executiveMut.error?.message}
          </p>
        )}
        {(state?.proactiveDecisions ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No new recommendations. TRINITY surfaces priorities from recorded business signals.
          </p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {(state?.proactiveDecisions ?? []).map((decision) => (
              <article
                key={decision.id}
                className="rounded-xl border border-border bg-background p-4"
              >
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-widest text-primary">
                    {decision.category}
                  </span>
                  <span className="text-[10px] uppercase text-muted-foreground">
                    {decision.riskLevel} risk
                  </span>
                </div>
                <h4 className="text-sm font-semibold">{decision.title}</h4>
                <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                  {decision.rationale}
                </p>
                <p className="mt-3 border-t border-border pt-3 text-xs leading-relaxed">
                  {decision.action}
                </p>
                <div className="mt-3 flex items-center justify-between text-[10px] text-muted-foreground">
                  <span>Recorded business evidence</span>
                  <span className="uppercase">{decision.status}</span>
                </div>
                {decision.status === "proposed" && (
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      disabled={executiveMut.isPending}
                      onClick={() =>
                        executiveMut.mutate({ id: decision.id, action: "approve", note: "" })
                      }
                      className="rounded-full bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      disabled={executiveMut.isPending}
                      onClick={() =>
                        executiveMut.mutate({ id: decision.id, action: "reject", note: "" })
                      }
                      className="rounded-full border border-border px-3 py-1.5 text-xs"
                    >
                      Dismiss
                    </button>
                  </div>
                )}
                {decision.status === "approved" && (
                  <div className="mt-3 space-y-2">
                    {decision.graphId ? (
                      <p className="text-xs text-primary">NEXUS plan prepared. See task graphs.</p>
                    ) : (
                      <button
                        type="button"
                        disabled={executiveMut.isPending}
                        onClick={() =>
                          executiveMut.mutate({ id: decision.id, action: "delegate", note: "" })
                        }
                        className="rounded-full bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground"
                      >
                        Prepare NEXUS plan
                      </button>
                    )}
                    <textarea
                      aria-label="Outcome evidence"
                      placeholder="Record the verified outcome"
                      maxLength={1000}
                      value={outcomeNotes[decision.id] ?? ""}
                      onChange={(event) =>
                        setOutcomeNotes((previous) => ({
                          ...previous,
                          [decision.id]: event.target.value,
                        }))
                      }
                      className="w-full rounded-lg border border-border bg-card p-2 text-xs"
                    />
                    <button
                      type="button"
                      disabled={
                        executiveMut.isPending ||
                        (outcomeNotes[decision.id] ?? "").trim().length < 3
                      }
                      onClick={() =>
                        executiveMut.mutate({
                          id: decision.id,
                          action: "complete",
                          note: outcomeNotes[decision.id] ?? "",
                        })
                      }
                      className="rounded-full border border-primary/40 px-3 py-1.5 text-xs text-primary"
                    >
                      Record completion
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
      <div className="grid gap-6 lg:grid-cols-[240px_1fr_320px]">
        {/* Conversations */}
        <div className="rounded-2xl border border-border bg-card p-3 space-y-2">
          <button
            type="button"
            disabled={sendMut.isPending}
            onClick={() => {
              setNewThread(true);
              setSelectedConvId(undefined);
            }}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-primary/50 py-2 text-xs font-bold uppercase text-primary"
          >
            <MessageSquarePlus className="size-3.5" /> New Thread
          </button>
          {(state?.conversations ?? []).map((c) => (
            <button
              key={c.id}
              type="button"
              disabled={sendMut.isPending}
              onClick={() => {
                setNewThread(false);
                setSelectedConvId(c.id);
              }}
              className={`w-full truncate rounded-xl border px-3 py-2 text-left text-xs ${
                !newThread && (selectedConvId ?? state?.activeConversationId) === c.id
                  ? "border-primary bg-primary/10"
                  : "border-border hover:border-primary/50"
              }`}
            >
              {c.title}
            </button>
          ))}
        </div>

        {/* Conversation Feed */}
        <div className="flex flex-col justify-between rounded-2xl border border-border bg-card p-5 min-h-[460px]">
          <div className="space-y-3 overflow-y-auto max-h-[420px] pr-1">
            {newThread || (state?.messages ?? []).length === 0 ? (
              <div className="py-12 text-center text-sm text-muted-foreground">
                <Sparkles className="mx-auto mb-3 size-6 text-primary" />
                Ask TRINITY about revenue, priorities, or switch to <strong>PLAN</strong> /{" "}
                <strong>EXECUTE</strong> to orchestrate NEXUS workflows.
              </div>
            ) : (
              state?.messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`rounded-xl border p-3 text-sm ${
                    msg.role === "owner"
                      ? "ml-8 border-primary/40 bg-primary/10"
                      : "mr-8 border-border bg-background"
                  }`}
                >
                  <p className="mb-1 font-mono text-[10px] uppercase text-muted-foreground">
                    {msg.role === "owner" ? "Owner" : "TRINITY"} · {msg.mode}
                  </p>
                  <pre className="whitespace-pre-wrap break-words font-sans">{msg.content}</pre>
                </div>
              ))
            )}
          </div>

          {stateQuery.isError && (
            <p role="alert" className="text-sm text-destructive">
              {stateQuery.error.message}
            </p>
          )}
          {sendMut.isError && (
            <p role="alert" className="text-sm text-destructive">
              {sendMut.error.message}
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-2" aria-label="Suggested business objectives">
            {quickObjectives.map((objective) => (
              <button
                key={objective.label}
                type="button"
                disabled={sendMut.isPending}
                onClick={() => {
                  setMode("PLAN");
                  setInput(objective.prompt);
                }}
                className="rounded-full border border-border px-3 py-1.5 text-xs hover:border-primary hover:text-primary"
              >
                {objective.label}
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Plan previews a strategy. Execute prepares an approval request; paid workflow steps do
            not run until approved.
          </p>
          <form onSubmit={handleSend} className="mt-4 flex gap-2 border-t border-border pt-4">
            <input
              aria-label="Message TRINITY"
              maxLength={4000}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={`[${mode}] Ask TRINITY or give an executive objective…`}
              className="flex-1 rounded-xl border border-border bg-background px-4 py-2.5 text-sm"
            />
            <button
              type="submit"
              disabled={sendMut.isPending || !input.trim()}
              className="inline-flex items-center gap-1.5 rounded-full bg-primary px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-primary-foreground"
            >
              <Send className="size-3.5" /> {sendMut.isPending ? "Running…" : mode}
            </button>
          </form>
        </div>

        {/* NEXUS Task Graphs & Capability Registry */}
        <div className="space-y-4">
          <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
            <div className="flex items-center gap-2">
              <ShieldAlert className="size-4 text-primary" />
              <p className="eyebrow">— NEXUS Task Graphs & Approvals</p>
            </div>
            {decideMut.isError && (
              <p role="alert" className="text-xs text-destructive">
                {decideMut.error.message}
              </p>
            )}
            {(state?.taskGraphs ?? []).length === 0 ? (
              <p className="text-xs text-muted-foreground">No active task graphs.</p>
            ) : (
              state?.taskGraphs.map((g) => (
                <div
                  key={g.id}
                  className="rounded-xl border border-border bg-background p-3 text-xs space-y-2"
                >
                  <p className="font-medium">{g.objective}</p>
                  <p className="text-muted-foreground">
                    Status:{" "}
                    <strong className="text-primary">
                      {g.status === "waiting_provider"
                        ? "Waiting for provider result"
                        : g.status.replaceAll("_", " ")}
                    </strong>{" "}
                    · Est. {formatUsdFromCents(g.estimated_cost_cents)}
                  </p>
                  {g.result_summary && (
                    <details>
                      <summary className="cursor-pointer text-primary">Execution details</summary>
                      <p className="mt-2 whitespace-pre-wrap break-words text-muted-foreground">
                        {g.result_summary}
                      </p>
                    </details>
                  )}
                  {g.status === "waiting_provider" && (
                    <p className="text-muted-foreground">
                      Submitted, not completed. Budget remains reserved until reconciliation. Do not
                      submit again.
                    </p>
                  )}
                  <NexusExecutionPanel graphId={g.id} />
                  {g.status === "awaiting_approval" && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={decideMut.isPending}
                        onClick={() => decideMut.mutate({ graphId: g.id, decision: "approve" })}
                        className="inline-flex items-center gap-1 rounded-full bg-primary px-3 py-1 text-[11px] font-bold text-primary-foreground"
                      >
                        <Check className="size-3" /> Approve
                      </button>
                      <button
                        type="button"
                        disabled={decideMut.isPending}
                        onClick={() => decideMut.mutate({ graphId: g.id, decision: "cancel" })}
                        className="inline-flex items-center gap-1 rounded-full border border-border px-3 py-1 text-[11px]"
                      >
                        <X className="size-3" /> Cancel
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="rounded-2xl border border-border bg-card p-4 space-y-2">
            <p className="eyebrow">— Capability Registry ({state?.capabilities.length ?? 0})</p>
            <div className="max-h-48 space-y-1.5 overflow-y-auto">
              {(state?.capabilities ?? []).map((c) => (
                <div key={c.toolId} className="flex items-center justify-between text-[11px]">
                  <span className="font-mono">{c.toolId}</span>
                  <span className="text-muted-foreground">
                    Tier {c.defaultTier} {c.requiresApproval ? "· Approval" : ""}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <AgencyReadinessPanel />
      <HqBrandPanel />
      <QuickCommercePanel />
      <ApifyResearchPanel />
      <AgencyInboxPanel />
      <InstagramOperationsPanel />
      <MuseGmailPanel />
    </div>
  );
}
