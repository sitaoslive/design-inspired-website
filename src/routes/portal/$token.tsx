import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Check, MessageSquareWarning } from "lucide-react";
import {
  approvePortalDeliverableFn,
  getPortalProjectFn,
  submitPortalRevisionFn,
  submitProjectIntakeFn,
} from "@/lib/console.functions";

export const Route = createFileRoute("/portal/$token")({
  component: ClientPortalPage,
  head: () => ({
    meta: [
      { title: "Client Review Portal — Trinity AI Studio" },
      { name: "robots", content: "noindex" },
    ],
  }),
});

type Onboarding = NonNullable<
  Awaited<ReturnType<typeof getPortalProjectFn>>["project"]
>["onboarding"];
function ProjectIntakeForm({
  token,
  onboarding,
  status,
}: {
  token: string;
  onboarding: Onboarding;
  status: string;
}) {
  const qc = useQueryClient();
  const [brief, setBrief] = useState(onboarding.brief);
  const [answers, setAnswers] = useState<string[]>(
    onboarding.requirements.map((_, i) => onboarding.answers[i] ?? ""),
  );
  const save = useMutation({
    mutationFn: () =>
      submitProjectIntakeFn({
        data: { token, brief, answers, expectedVersion: onboarding.version },
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["portal-project", token] }),
  });
  const editable = status === "onboarding";
  return (
    <section className="rounded-2xl border border-primary/40 bg-card p-5 space-y-4">
      <p className="eyebrow">— Your personalised project brief</p>
      <h2 className="font-display text-2xl">{onboarding.offerName}</h2>
      {onboarding.description && (
        <p className="text-sm text-muted-foreground">{onboarding.description}</p>
      )}
      {onboarding.deliverables.length > 0 && (
        <div>
          <h3 className="font-semibold text-sm">Your agreed deliverables</h3>
          {onboarding.deliverables.map((d, i) => (
            <p key={i} className="mt-1 text-sm">
              • {d}
            </p>
          ))}
        </div>
      )}
      {!onboarding.hasSavedScope && (
        <p className="text-xs text-muted-foreground">
          This project has no saved service scope. Confirm its agreed deliverables directly with
          your studio.
        </p>
      )}
      <p className="text-sm text-primary">
        {onboarding.reviewedAt
          ? "Brief accepted — production can begin."
          : onboarding.submittedAt
            ? "Brief submitted — waiting for studio review."
            : "Tell us what you need so we can prepare your project."}
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
        className="space-y-3"
      >
        <fieldset disabled={!editable || save.isPending} className="space-y-3 disabled:opacity-70">
          <label className="block text-sm font-medium">
            Your objective and creative brief
            <textarea
              required
              maxLength={5000}
              rows={5}
              className="mt-1 w-full rounded-xl border border-border bg-background p-3 text-sm"
              value={brief}
              onChange={(e) => setBrief(e.target.value)}
              placeholder="What would success look like for your business?"
            />
          </label>
          {onboarding.requirements.map((q, i) => (
            <label key={i} className="block text-sm font-medium">
              {q}
              <textarea
                required
                maxLength={2000}
                rows={3}
                className="mt-1 w-full rounded-xl border border-border bg-background p-3 text-sm"
                value={answers[i] ?? ""}
                onChange={(e) =>
                  setAnswers((prev) => prev.map((a, index) => (index === i ? e.target.value : a)))
                }
              />
            </label>
          ))}
          {editable && (
            <button
              disabled={!brief.trim() || answers.some((a) => !a.trim())}
              className="rounded-full bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
            >
              {save.isPending
                ? "Saving…"
                : onboarding.version
                  ? "Update my brief"
                  : "Submit my brief"}
            </button>
          )}
        </fieldset>
        {save.isError && (
          <p role="alert" className="text-destructive text-sm">
            {save.error.message}
          </p>
        )}
        {save.isSuccess && (
          <p role="status" className="text-primary text-sm">
            Brief saved.
          </p>
        )}
      </form>
    </section>
  );
}
function ClientPortalPage() {
  const { token } = Route.useParams();
  const qc = useQueryClient();
  const [notes, setNotes] = useState("");
  const [revisionAsset, setRevisionAsset] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ["portal-project", token],
    queryFn: () => getPortalProjectFn({ data: { token } }),
  });

  const approveMut = useMutation({
    mutationFn: (deliverableId: string) =>
      approvePortalDeliverableFn({ data: { token, deliverableId } }),
    onSuccess: async () => {
      setFeedback("Deliverable approved. Thank you!");
      await qc.invalidateQueries({ queryKey: ["portal-project", token] });
    },
  });

  const revMut = useMutation({
    mutationFn: (deliverableId?: string) =>
      submitPortalRevisionFn({ data: { token, deliverableId, notes } }),
    onSuccess: async (res) => {
      setNotes("");
      setFeedback(
        `Revision round ${res.round} recorded.${res.billable ? " Note: this exceeds included rounds and is marked billable." : ""}`,
      );
      await qc.invalidateQueries({ queryKey: ["portal-project", token] });
    },
  });

  const data = query.data;

  return (
    <section className="mx-auto max-w-4xl px-5 pb-28 pt-36">
      <p className="eyebrow">— Trinity AI Studio · Client Portal</p>
      {query.isPending ? (
        <p role="status" className="mt-4">
          Loading your private project…
        </p>
      ) : query.isError ? (
        <p role="alert" className="mt-4 text-destructive">
          {query.error.message}
        </p>
      ) : !data?.found ? (
        <h1 className="mt-4 font-display text-4xl">Portal link not found.</h1>
      ) : data.expired ? (
        <h1 className="mt-4 font-display text-4xl">This review link has expired.</h1>
      ) : (
        data.project && (
          <div className="mt-4 space-y-8">
            <div>
              <h1 className="font-display text-5xl">
                {data.project.clientName} <span className="text-primary">Review</span>
              </h1>
              <p className="mt-2 text-sm text-muted-foreground">
                Status: <strong>{data.project.status}</strong> · Revision Round{" "}
                <strong>
                  {data.project.revisionRoundsUsed} of {data.project.revisionRoundsIncluded}
                </strong>
                {data.project.revisionRoundsUsed > data.project.revisionRoundsIncluded &&
                  " (extra rounds are billed)"}
              </p>
            </div>

            <ProjectIntakeForm
              key={data.project.id + ":" + data.project.onboarding.version}
              token={token}
              onboarding={data.project.onboarding}
              status={data.project.status}
            />
            {data.project.showWowUpgradeCredit && (
              <div className="rounded-2xl border border-primary bg-primary/10 p-5">
                <p className="font-display text-2xl text-primary">
                  Upgrade to Campaign Pack — \$497 USD Credited
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Your WOW Reel investment is credited in full for 14 days from purchase.
                </p>
              </div>
            )}

            {feedback && (
              <div className="rounded-xl border border-primary/50 bg-card px-4 py-3 text-sm">
                {feedback}
              </div>
            )}

            <div className="space-y-4">
              {data.project.deliverables.map((d) => (
                <div key={d.id} className="rounded-2xl border border-border bg-card p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="font-display text-2xl">
                        {d.title} (v{d.version})
                      </p>
                      <p className="text-xs text-muted-foreground">Status: {d.status}</p>
                    </div>
                    <button
                      type="button"
                      disabled={
                        approveMut.isPending ||
                        d.status !== "in_review" ||
                        !d.signedUrl ||
                        !["in_review", "delivered"].includes(data.project!.status) ||
                        data.project!.deliverables.some(
                          (n) => n.title === d.title && n.version > d.version,
                        )
                      }
                      onClick={() => approveMut.mutate(d.id)}
                      className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-xs font-bold uppercase tracking-wider text-primary-foreground"
                    >
                      <Check className="size-3.5" /> Approve
                    </button>
                  </div>
                  {d.signedUrl && (
                    <a
                      href={d.signedUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block text-sm text-primary underline"
                    >
                      Open deliverable
                    </a>
                  )}
                </div>
              ))}
            </div>

            {approveMut.isError && (
              <p role="alert" className="text-sm text-destructive">
                {approveMut.error.message}
              </p>
            )}
            {revMut.isError && (
              <p role="alert" className="text-sm text-destructive">
                {revMut.error.message}
              </p>
            )}
            <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
              <div className="flex items-center gap-2">
                <MessageSquareWarning className="size-4 text-primary" />
                <p className="font-display text-xl">Request Changes</p>
              </div>
              <label className="block text-sm">
                Which deliverable needs changes?
                <select
                  value={revisionAsset}
                  onChange={(e) => setRevisionAsset(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-border bg-background p-2"
                >
                  <option value="">General project feedback</option>
                  {data.project.deliverables
                    .filter(
                      (d) =>
                        !data.project!.deliverables.some(
                          (n) => n.title === d.title && n.version > d.version,
                        ),
                    )
                    .map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.title} (v{d.version})
                      </option>
                    ))}
                </select>
              </label>
              <textarea
                rows={4}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Describe the exact changes you would like…"
                className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm"
              />
              <button
                type="button"
                disabled={
                  !notes.trim() ||
                  revMut.isPending ||
                  !["in_review", "revision", "delivered"].includes(data.project.status)
                }
                onClick={() => revMut.mutate(revisionAsset || undefined)}
                className="rounded-full border border-primary px-5 py-2 text-xs font-bold uppercase tracking-wider text-primary"
              >
                Submit Revision Request
              </button>
            </div>
          </div>
        )
      )}
    </section>
  );
}
