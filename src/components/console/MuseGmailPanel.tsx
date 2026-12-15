import { useMutation, useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Mail, RefreshCw } from "lucide-react";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  createTrinityGmailDraftFn,
  fetchTrinityGmailInboxFn,
} from "@/lib/trinity-assistant.functions";

export function TrinityGmailPanel() {
  const [to, setTo] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [draftMsg, setDraftMsg] = useState<string | null>(null);

  const inboxQuery = useQuery({
    queryKey: ["trinity-gmail-inbox"],
    queryFn: async () => {
      const headers = await getConsoleAuthHeaders();
      return fetchTrinityGmailInboxFn({ headers });
    },
  });

  const draftMut = useMutation({
    mutationFn: async () => {
      const headers = await getConsoleAuthHeaders();
      return createTrinityGmailDraftFn({
        data: { to: to.trim(), subject: subject.trim(), body: body.trim() },
        headers,
      });
    },
    onSuccess: (res) => {
      setTo("");
      setSubject("");
      setBody("");
      setDraftMsg(`Gmail draft created (${res.id}).`);
    },
    onError: (err) => setDraftMsg(err.message),
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!to.trim() || !subject.trim() || !body.trim()) return;
    draftMut.mutate();
  }

  const inbox = inboxQuery.data;

  return (
    <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Mail className="size-4 text-primary" />
          <h3 className="font-display text-xl">Owner Gmail Inbox &amp; Drafts</h3>
        </div>
        <button
          type="button"
          onClick={() => void inboxQuery.refetch()}
          className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-xs hover:border-primary"
        >
          <RefreshCw className="size-3.5" /> Refresh
        </button>
      </div>

      {inbox && !inbox.configured ? (
        <p className="rounded-xl border border-primary/40 bg-primary/10 px-3 py-2 text-xs text-muted-foreground">
          CONFIGURATION REQUIRED: Set <code>GMAIL_ACCESS_TOKEN</code> in server environment to read
          owner inbox threads and save drafts.
        </p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2 max-h-56 overflow-y-auto">
            {(inbox?.threads ?? []).length === 0 ? (
              <p className="text-xs text-muted-foreground">
                {inbox?.error ? `Gmail: ${inbox.error}` : "No inbox threads loaded."}
              </p>
            ) : (
              inbox?.threads.map((t) => (
                <div
                  key={t.id}
                  className="rounded-xl border border-border bg-background p-2.5 text-xs"
                >
                  <p className="font-mono text-[10px] text-primary">Thread {t.id}</p>
                  <p className="mt-1 text-muted-foreground">{t.snippet}</p>
                </div>
              ))
            )}
          </div>

          <form onSubmit={onSubmit} className="space-y-2">
            <input
              type="email"
              required
              placeholder="Recipient email"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs"
            />
            <input
              type="text"
              required
              placeholder="Subject"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs"
            />
            <textarea
              required
              rows={3}
              placeholder="Draft body (saved as Gmail draft, never auto-sent)…"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs"
            />
            <button
              type="submit"
              disabled={draftMut.isPending}
              className="rounded-full border border-primary px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-primary"
            >
              {draftMut.isPending ? "Saving Draft…" : "Save Gmail Draft"}
            </button>
            {draftMsg && <p className="text-xs text-muted-foreground">{draftMsg}</p>}
          </form>
        </div>
      )}
    </div>
  );
}

export { TrinityGmailPanel as MuseGmailPanel };
