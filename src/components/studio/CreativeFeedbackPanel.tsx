import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import { saveAssetReviewFn } from "@/lib/creative-memory.functions";
import type { StudioAssetRow } from "@/lib/studios.server";
export function CreativeFeedbackPanel({ asset }: { asset: StudioAssetRow }) {
  const qc = useQueryClient(),
    [status, setStatus] = useState(asset.reviewStatus),
    [scope, setScope] = useState(asset.reuseScope),
    [feedback, setFeedback] = useState(asset.creativeFeedback);
  const save = useMutation({
    mutationFn: async () =>
      saveAssetReviewFn({
        headers: await getConsoleAuthHeaders(),
        data: {
          assetId: asset.id,
          revision: asset.reviewRevision,
          status,
          scope: status === "approved" ? scope : "none",
          feedback,
        },
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["customer-workspace-extras"] }),
  });
  const field = "block mt-1 w-full rounded border border-border bg-background p-2 text-xs";
  return (
    <details className="rounded-lg border border-border p-3 space-y-2">
      <summary className="cursor-pointer text-sm font-semibold">
        Creative feedback · {asset.reviewStatus}
      </summary>
      <p className="text-xs text-muted-foreground">
        Approve what works, reject what doesn't, and choose exactly what Trinity should remember.
        Only your saved feedback is reused, not arbitrary generated text.
      </p>
      <label className="block text-xs">
        Review
        <select
          value={status}
          onChange={(e) => {
            const value = e.target.value;
            if (value === "unreviewed" || value === "approved" || value === "rejected") {
              setStatus(value);
              if (value !== "approved") setScope("none");
            }
          }}
          className={field}
        >
          <option value="unreviewed">Not reviewed</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
        </select>
      </label>
      <label className="block text-xs">
        What should Trinity learn?
        <textarea
          value={feedback}
          onChange={(e) => setFeedback(e.target.value)}
          rows={3}
          maxLength={1500}
          className={field}
          placeholder="e.g. Keep the product centered and use warm natural light"
        />
      </label>
      {status === "approved" && (
        <label className="block text-xs">
          Reuse preference
          <select
            value={scope}
            onChange={(e) => {
              const value = e.target.value;
              if (value === "none" || value === "project" || value === "brand") setScope(value);
            }}
            className={field}
          >
            <option value="none">Do not reuse</option>
            <option value="project">Only this project or standalone workspace</option>
            <option value="brand">Future work for this brand</option>
          </select>
        </label>
      )}
      <button
        type="button"
        disabled={save.isPending || (status === "approved" && scope !== "none" && !feedback.trim())}
        onClick={() => save.mutate()}
        className="rounded-full border border-primary px-3 py-2 text-xs text-primary disabled:opacity-50"
      >
        Save feedback
      </button>
      {save.isError && (
        <p role="alert" className="text-xs text-destructive">
          {save.error.message}
        </p>
      )}
      {save.isSuccess && (
        <p role="status" className="text-xs">
          Feedback saved.
        </p>
      )}
    </details>
  );
}
