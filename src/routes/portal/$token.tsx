import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Check, MessageSquareWarning } from "lucide-react";
import {
  approvePortalDeliverableFn,
  getPortalProjectFn,
  submitPortalRevisionFn,
} from "@/lib/console.functions";

export const Route = createFileRoute("/portal/$token")({
  component: ClientPortalPage,
  head: () => ({
    meta: [{ title: "Client Review Portal — Trinity AI Studio" }, { name: "robots", content: "noindex" }],
  }),
});

function ClientPortalPage() {
  const { token } = Route.useParams();
  const qc = useQueryClient();
  const [notes, setNotes] = useState("");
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
      {!data?.found ? (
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
                      disabled={approveMut.isPending}
                      onClick={() => approveMut.mutate(d.id)}
                      className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-xs font-bold uppercase tracking-wider text-primary-foreground"
                    >
                      <Check className="size-3.5" /> Approve
                    </button>
                  </div>
                  {d.signedUrl && (
                    <video src={d.signedUrl} controls className="w-full rounded-xl border border-border" />
                  )}
                </div>
              ))}
            </div>

            <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
              <div className="flex items-center gap-2">
                <MessageSquareWarning className="size-4 text-primary" />
                <p className="font-display text-xl">Request Changes</p>
              </div>
              <textarea
                rows={4}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Describe the exact changes you would like…"
                className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm"
              />
              <button
                type="button"
                disabled={!notes.trim() || revMut.isPending}
                onClick={() => revMut.mutate(data.project?.deliverables[0]?.id)}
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
