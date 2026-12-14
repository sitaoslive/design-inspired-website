import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  cancelInstagramPublicationFn,
  listInstagramPublicationsFn,
  queueInstagramPublicationFn,
} from "@/lib/instagram-publication.functions";

export function InstagramOperationsPanel() {
  const qc = useQueryClient();
  const [selected, setSelected] = useState("");
  const [urls, setUrls] = useState("");
  const [caption, setCaption] = useState("");
  const [schedule, setSchedule] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const query = useQuery({
    queryKey: ["instagram-publications"],
    queryFn: async () => listInstagramPublicationsFn({ headers: await getConsoleAuthHeaders() }),
    retry: false,
  });
  const candidate = query.data?.candidates.find((c) => c.assetId + ":" + c.assetIndex === selected);
  const refresh = () => qc.invalidateQueries({ queryKey: ["instagram-publications"] });
  const queue = useMutation({
    mutationFn: async () => {
      if (!candidate || !confirmed) throw new Error("Review and confirm the final creative first.");
      return queueInstagramPublicationFn({
        headers: await getConsoleAuthHeaders(),
        data: {
          assetId: candidate.assetId,
          revision: candidate.revision,
          assetIndex: candidate.assetIndex,
          mediaUrls: urls
            .split("\n")
            .map((u) => u.trim())
            .filter(Boolean),
          caption: caption.trim(),
          scheduledAt: schedule ? new Date(schedule).toISOString() : new Date().toISOString(),
          confirmedFinalMedia: true,
        },
      });
    },
    onSuccess: () => {
      setConfirmed(false);
      void refresh();
    },
  });
  const cancel = useMutation({
    mutationFn: async (id: string) =>
      cancelInstagramPublicationFn({ data: { id }, headers: await getConsoleAuthHeaders() }),
    onSuccess: () => void refresh(),
  });
  return (
    <section className="rounded-2xl border border-primary/25 bg-card p-5 space-y-4">
      <div>
        <p className="eyebrow">— Social production operations</p>
        <h3 className="text-xl font-semibold">Instagram publishing & real performance</h3>
        <p className="text-sm text-muted-foreground">
          Owner-only scheduled publication of final reviewed media. The worker saves container IDs,
          stops ambiguous submissions and collects insights at approximately 24h, 72h and 7d.
        </p>
      </div>
      <button
        type="button"
        className="rounded-full border border-border px-4 py-2 text-xs"
        onClick={() => void refresh()}
      >
        Refresh
      </button>
      {query.isError && (
        <p className="text-sm text-muted-foreground">
          Instagram operations unavailable. Check designated owner and server configuration.
        </p>
      )}
      {query.data && !query.data.enabled && (
        <p className="text-sm text-muted-foreground">Publishing disabled by administrator.</p>
      )}
      {query.data?.enabled && (
        <div className="space-y-3 rounded-xl border border-border p-4">
          <label className="block text-sm">
            Approved creative
            <select
              className="block w-full bg-background border border-border rounded-lg p-2"
              value={selected}
              onChange={(e) => {
                const key = e.target.value;
                setSelected(key);
                setConfirmed(false);
                setUrls("");
                setCaption(
                  query.data?.candidates.find((c) => c.assetId + ":" + c.assetIndex === key)
                    ?.caption ?? "",
                );
              }}
            >
              <option value="">Select a saved approved Reel or carousel</option>
              {query.data.candidates.map((c) => (
                <option key={c.assetId + ":" + c.assetIndex} value={c.assetId + ":" + c.assetIndex}>
                  {c.title} · {c.format} · {c.fileCount} files
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            Final public media URLs (one per line, in order)
            <textarea
              className="block w-full bg-background border border-border rounded-lg p-2"
              value={urls}
              onChange={(e) => {
                setUrls(e.target.value);
                setConfirmed(false);
              }}
              rows={4}
            />
          </label>
          <p className="text-xs text-muted-foreground">
            Use final JPEG slides or a final MP4 Reel on an approved immutable public host. Raw
            prompts and unfinished keyframes are not publishable media.
          </p>
          <label className="block text-sm">
            Final caption and required disclosures
            <textarea
              className="block w-full bg-background border border-border rounded-lg p-2"
              value={caption}
              onChange={(e) => {
                setCaption(e.target.value);
                setConfirmed(false);
              }}
              rows={4}
              maxLength={2200}
            />
          </label>
          <label className="block text-sm">
            Start processing at (local time; blank = next worker tick)
            <input
              type="datetime-local"
              className="block bg-background border border-border rounded-lg p-2"
              value={schedule}
              onChange={(e) => {
                setSchedule(e.target.value);
                setConfirmed(false);
              }}
            />
          </label>
          <label className="flex gap-2 text-sm">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            I reviewed all final media, rights, disclosures and caption, and authorize publication
            to the configured account.
          </label>
          <button
            type="button"
            disabled={!candidate || !confirmed || queue.isPending || !caption.trim()}
            className="rounded-full bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50"
            onClick={() => queue.mutate()}
          >
            Authorize and schedule publication
          </button>
          {queue.data && (
            <p className="text-sm">
              {queue.data.existing
                ? "Existing publication recovered; no duplicate created."
                : "Publication queued, not yet published."}
            </p>
          )}
        </div>
      )}
      {(queue.isError || cancel.isError) && (
        <p role="alert" className="text-sm text-destructive">
          {queue.error?.message ?? cancel.error?.message}
        </p>
      )}
      {(query.data?.items ?? []).map((item) => (
        <article
          key={item.id}
          className="rounded-xl border border-border bg-background p-4 text-sm space-y-2"
        >
          <p className="font-semibold">{item.concept}</p>
          <p className="text-xs">
            {item.format} · {item.status} · {item.phase} ·{" "}
            {new Date(item.scheduledAt).toLocaleString()}
          </p>
          {item.mediaId && (
            <p className="text-xs text-primary">Verified provider media ID: {item.mediaId}</p>
          )}
          {item.error && <p className="text-xs text-destructive">{item.error}</p>}
          {item.status === "queued" && (
            <button
              type="button"
              disabled={cancel.isPending}
              className="rounded-full border border-border px-3 py-1 text-xs"
              onClick={() => cancel.mutate(item.id)}
            >
              Cancel queued publication
            </button>
          )}
          {item.observations.map((o) => (
            <p key={o.windowHours} className="text-xs text-muted-foreground">
              {o.windowHours}h window (actual {o.actualAgeHours.toFixed(1)}h): reach{" "}
              {o.reach ?? "unknown"} · shares {o.shares ?? "unknown"} · saves {o.saved ?? "unknown"}{" "}
              · views {o.views ?? "unknown"}
            </p>
          ))}
        </article>
      ))}
    </section>
  );
}
