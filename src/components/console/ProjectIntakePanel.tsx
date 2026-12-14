import { ProjectWorkflowPanel } from "./ProjectWorkflowPanel";
import { ProjectDeliveryPanel } from "./ProjectDeliveryPanel";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  getOwnerProjectIntakeFn,
  acceptProjectIntakeFn,
  revokeProjectPortalFn,
} from "@/lib/console.functions";
export function ProjectIntakePanel({ projectId }: { projectId: string }) {
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const qc = useQueryClient();
  const key = ["project-intake", projectId];
  const query = useQuery({
    queryKey: key,
    queryFn: async () =>
      getOwnerProjectIntakeFn({ headers: await getConsoleAuthHeaders(), data: { projectId } }),
    enabled: open,
  });
  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: key }),
      qc.invalidateQueries({ queryKey: ["console-pipeline"] }),
    ]);
  };
  const accept = useMutation({
    mutationFn: async (version: number) =>
      acceptProjectIntakeFn({
        headers: await getConsoleAuthHeaders(),
        data: { projectId, version },
      }),
    onSuccess: refresh,
  });
  const revoke = useMutation({
    mutationFn: async () =>
      revokeProjectPortalFn({ headers: await getConsoleAuthHeaders(), data: { projectId } }),
    onSuccess: async () => {
      setConfirm(false);
      await refresh();
    },
  });
  const d = query.data;
  return (
    <details
      onToggle={(e) => setOpen(e.currentTarget.open)}
      className="mt-3 rounded-lg border border-border p-3 text-xs"
    >
      <summary className="cursor-pointer font-semibold">Client brief & access</summary>
      {open && (
        <div className="mt-3 space-y-3">
          {query.isPending && <p role="status">Loading client brief…</p>}
          {query.isError && (
            <p role="alert" className="text-destructive">
              {query.error.message}
            </p>
          )}
          {d && (
            <>
              <p className="font-semibold">{d.offerName}</p>
              <p className="text-muted-foreground">
                {d.reviewedAt
                  ? "Accepted"
                  : d.submittedAt
                    ? "Awaiting your review"
                    : "Waiting for the client to submit a brief"}
              </p>
              {d.deliverables.map((item, i) => (
                <p key={i}>Deliverable: {item}</p>
              ))}
              {d.submittedAt && (
                <>
                  <p className="whitespace-pre-wrap break-words">{d.brief}</p>
                  {d.requirements.map((q, i) => (
                    <div key={i}>
                      <p className="font-semibold">{q}</p>
                      <p className="whitespace-pre-wrap break-words">{d.answers[i]}</p>
                    </div>
                  ))}
                </>
              )}
              {d.status === "onboarding" && d.version > 0 && !d.reviewedAt && (
                <button
                  type="button"
                  disabled={accept.isPending || query.isFetching}
                  onClick={() => accept.mutate(d.version)}
                  className="rounded-full bg-primary px-3 py-2 text-primary-foreground disabled:opacity-50"
                >
                  Accept brief & start production
                </button>
              )}
              <ProjectWorkflowPanel projectId={projectId} />
              <ProjectDeliveryPanel projectId={projectId} scope={d.deliverables} />
              {accept.isSuccess && (
                <p role="status" className="text-primary">
                  Brief accepted; project is in production.
                </p>
              )}
              {accept.isError && (
                <p role="alert" className="text-destructive">
                  {accept.error.message}
                </p>
              )}
            </>
          )}
          <div className="border-t border-border pt-3">
            <button
              type="button"
              onClick={() => setConfirm((v) => !v)}
              className="underline text-destructive"
            >
              Revoke client portal link
            </button>
            {confirm && (
              <div className="mt-2 space-y-2">
                <p>
                  The existing link will stop opening the portal. Previously issued file links may
                  work until they expire.
                </p>
                <button
                  type="button"
                  disabled={revoke.isPending}
                  onClick={() => revoke.mutate()}
                  className="rounded-full border border-destructive px-3 py-1 text-destructive"
                >
                  Confirm revocation
                </button>
              </div>
            )}
            {revoke.isSuccess && <p role="status">Portal link revoked.</p>}
            {revoke.isError && (
              <p role="alert" className="text-destructive">
                {revoke.error.message}
              </p>
            )}
          </div>
        </div>
      )}
    </details>
  );
}
