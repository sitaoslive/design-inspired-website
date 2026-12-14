import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import { listAgencyInboxFn, sendAgencyDraftFn } from "@/lib/agency-inbox.functions";

export function AgencyInboxPanel() {
  const qc = useQueryClient();
  const [channel, setChannel] = useState("all");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const query = useQuery({
    queryKey: ["agency-inbox"],
    queryFn: async () => listAgencyInboxFn({ headers: await getConsoleAuthHeaders() }),
    refetchInterval: 15000,
    retry: false,
  });
  const send = useMutation({
    mutationFn: async (data: { id: string; reply: string }) =>
      sendAgencyDraftFn({ data, headers: await getConsoleAuthHeaders() }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["agency-inbox"] }),
  });
  const rows = query.data?.rows ?? [];
  return (
    <section className="rounded-2xl border border-primary/30 bg-card p-5 space-y-4">
      <header>
        <p className="eyebrow">— Customer concierge</p>
        <h2 className="text-2xl font-semibold">
          {query.data?.commentsOnly
            ? "Instagram comments & historical inbox"
            : "Customer concierge inbox"}
        </h2>
        <p className="text-sm text-muted-foreground">
          Review sales, support and exceptional requests across your authorized business channels.
          Uncertain sends are never repeated automatically.
        </p>
      </header>
      {query.data?.commentsOnly && (
        <p className="text-sm text-muted-foreground">
          Direct messages use Channel Sales. Public comments require approval; historical
          direct-message records are read-only to avoid duplicate replies.
        </p>
      )}
      {query.isError && (
        <p role="alert" className="text-sm text-destructive">
          Inbox unavailable. Verify database migration and account configuration.
        </p>
      )}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {["queued", "draft", "escalated", "uncertain"].map((status) => (
          <div className="rounded-lg bg-background p-3" key={status}>
            <p className="text-xs capitalize">{status}</p>
            <p className="font-bold text-xl">{rows.filter((r) => r.status === status).length}</p>
          </div>
        ))}
      </div>
      <label className="block text-xs">
        Channel
        <select
          className="ml-2 rounded border bg-background p-2"
          value={channel}
          onChange={(e) => setChannel(e.target.value)}
        >
          {["all", "instagram", "instagram_comment", "messenger", "whatsapp"].map((c) => (
            <option key={c} value={c}>
              {c.replaceAll("_", " ")}
            </option>
          ))}
        </select>
      </label>
      {rows
        .filter((r) => channel === "all" || r.channel === channel)
        .map((r) => {
          const id = String(r.id);
          const reply = drafts[id] ?? String(r.reply ?? "");
          const actionable =
            (r.status === "draft" || r.status === "escalated") &&
            (!query.data?.commentsOnly || r.channel === "instagram_comment");
          return (
            <article
              key={id}
              className="rounded-xl border border-border bg-background p-4 space-y-2"
            >
              <p className="text-xs uppercase tracking-wider text-primary">
                {String(r.channel).replaceAll("_", " ")} · {r.status} ·{" "}
                {new Date(String(r.received_at)).toLocaleString()}
              </p>
              <p className="whitespace-pre-wrap break-words text-sm">{r.body}</p>
              {r.reason && <p className="text-xs text-muted-foreground">{r.reason}</p>}
              {actionable ? (
                <>
                  <textarea
                    aria-label="Review customer reply"
                    rows={4}
                    maxLength={800}
                    className="w-full rounded-lg border border-border bg-card p-3 text-sm"
                    value={reply}
                    onChange={(e) => setDrafts((d) => ({ ...d, [id]: e.target.value }))}
                  />
                  <button
                    type="button"
                    className="rounded-full bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50"
                    disabled={!reply.trim() || send.isPending}
                    onClick={() => send.mutate({ id, reply: reply.trim() })}
                  >
                    Approve and send reply
                  </button>
                </>
              ) : (
                r.reply && (
                  <p className="whitespace-pre-wrap rounded-lg border border-border p-3 text-sm">
                    {r.reply}
                  </p>
                )
              )}
              {r.provider_reply_id && (
                <p className="text-xs text-muted-foreground">Provider confirmed reply</p>
              )}
            </article>
          );
        })}
      {query.isSuccess && !rows.length && (
        <p className="text-sm text-muted-foreground">No received conversations yet.</p>
      )}
      {send.isError && (
        <p role="alert" className="text-sm text-destructive">
          {send.error.message}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        Counts reflect the latest 40 received messages, not total account volume.
      </p>
    </section>
  );
}
