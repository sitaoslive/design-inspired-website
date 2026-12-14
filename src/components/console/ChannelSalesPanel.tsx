import { AuthorizedReplyPanel } from "./AuthorizedReplyPanel";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  listChannelSalesFn,
  prepareChannelDraftFn,
  sendChannelReplyFn,
} from "@/lib/channel-sales.functions";

export function ChannelSalesPanel() {
  const qc = useQueryClient();
  const key = ["hq-channel-inbox"];
  const query = useQuery({
    queryKey: key,
    queryFn: async () => listChannelSalesFn({ headers: await getConsoleAuthHeaders() }),
    refetchInterval: 30000,
  });
  const refresh = () => qc.invalidateQueries({ queryKey: key });
  const draft = useMutation({
    mutationFn: async (id: string) =>
      prepareChannelDraftFn({ data: { id }, headers: await getConsoleAuthHeaders() }),
    onSuccess: refresh,
  });
  const send = useMutation({
    mutationFn: async (data: { id: string; text: string }) =>
      sendChannelReplyFn({ data, headers: await getConsoleAuthHeaders() }),
    onSuccess: refresh,
  });
  return (
    <section className="space-y-3 rounded-xl border border-border p-4">
      <h3 className="font-display text-xl">Customer conversations</h3>
      <p className="text-xs text-muted-foreground">
        WhatsApp, Messenger and Instagram text enquiries. TRINITY prepares a private reply; you
        review novel replies or authorize exact common answers below. No bulk outreach.
      </p>
      <AuthorizedReplyPanel />
      {query.data?.channels.map((item) => (
        <p key={item.channel} className="text-xs">
          {item.channel}:{" "}
          {item.configured ? "Configured · live test required" : "Connection required"}
        </p>
      ))}
      {(query.error || draft.error || send.error) && (
        <p role="alert" className="text-xs text-destructive">
          {(query.error || draft.error || send.error)?.message}
        </p>
      )}
      {query.data?.messages.length === 0 && <p className="text-sm">No inbound messages yet.</p>}
      {query.data?.messages.map((item) => (
        <details key={item.id} className="rounded-lg border border-border p-3 text-sm">
          <summary className="cursor-pointer font-semibold">
            {item.channel} · {item.status} · {new Date(item.received_at).toLocaleString()}
          </summary>
          <p className="mt-2 whitespace-pre-wrap break-words">{item.body}</p>
          {item.internal_note && (
            <p className="mt-2 text-xs text-muted-foreground">{item.internal_note}</p>
          )}
          {item.status === "new" && (
            <button
              type="button"
              disabled={draft.isPending}
              onClick={() => draft.mutate(item.id)}
              className="mt-2 text-primary underline"
            >
              Prepare reply with TRINITY
            </button>
          )}
          {["new", "draft"].includes(item.status) && (
            <form
              key={item.draft ?? "empty"}
              className="mt-3 space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                const text = new FormData(e.currentTarget).get("reply");
                if (typeof text === "string") send.mutate({ id: item.id, text });
              }}
            >
              <label className="block text-xs">
                Exact reply
                <textarea
                  name="reply"
                  defaultValue={item.draft ?? ""}
                  required
                  maxLength={1000}
                  className="mt-1 block w-full rounded-lg border border-border bg-background p-2"
                />
              </label>
              <label className="flex gap-2 text-xs">
                <input type="checkbox" required />I approve this exact reply to the current inbound
                request.
              </label>
              <button
                disabled={send.isPending || !query.data?.sendingEnabled}
                type="submit"
                className="rounded-full bg-primary px-4 py-2 text-xs text-primary-foreground disabled:opacity-40"
              >
                Send approved reply
              </button>
            </form>
          )}
        </details>
      ))}
    </section>
  );
}
