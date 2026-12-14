import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import { createAutoRuleFn, disableAutoRuleFn, listAutoRulesFn } from "@/lib/auto-reply.functions";
import { channelSchema } from "@/domain/channel-sales";
const form = z.object({
  channel: channelSchema,
  trigger: z.string().min(3).max(300),
  reply: z.string().min(5).max(1000),
  days: z.coerce.number().int().min(1).max(30),
});
export function AuthorizedReplyPanel() {
  const qc = useQueryClient();
  const key = ["authorized-replies"];
  const query = useQuery({
    queryKey: key,
    queryFn: async () => listAutoRulesFn({ headers: await getConsoleAuthHeaders() }),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: key });
  const create = useMutation({
    mutationFn: async (data: z.infer<typeof form>) =>
      createAutoRuleFn({ data, headers: await getConsoleAuthHeaders() }),
    onSuccess: refresh,
  });
  const disable = useMutation({
    mutationFn: async (id: string) =>
      disableAutoRuleFn({ data: { id }, headers: await getConsoleAuthHeaders() }),
    onSuccess: refresh,
  });
  const field = "mt-1 block w-full rounded-lg border border-border bg-background p-2 text-sm";
  return (
    <details className="rounded-xl border border-border p-3 space-y-3">
      <summary className="cursor-pointer font-semibold text-sm">
        Automate common customer questions
      </summary>
      <p className="text-xs text-muted-foreground">
        Preapprove an exact inbound question and exact answer, including a verified purchase link if
        relevant. TRINITY never invents financial terms. Ten attempted automatic replies per rolling
        day across HQ, at most one per recipient per day. Other questions stay in the review inbox.
      </p>
      <p className="text-xs">
        Worker authorization: {query.data?.enabled ? "Enabled · account test required" : "Disabled"}
      </p>
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          const parsed = form.safeParse(Object.fromEntries(new FormData(e.currentTarget)));
          if (parsed.success) create.mutate(parsed.data);
        }}
      >
        <label className="block text-xs">
          Connected channel
          <select name="channel" required className={field}>
            <option value="">Choose channel</option>
            {query.data?.channels.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-xs">
          Exact incoming question
          <input name="trigger" required minLength={3} maxLength={300} className={field} />
        </label>
        <label className="block text-xs">
          Approved answer
          <textarea name="reply" required minLength={5} maxLength={1000} className={field} />
        </label>
        <label className="block text-xs">
          Approval valid for days
          <input
            name="days"
            required
            type="number"
            min={1}
            max={30}
            defaultValue={7}
            className={field}
          />
        </label>
        <label className="flex gap-2 text-xs">
          <input type="checkbox" required />I approve this exact response only to this matching
          inbound question, and have verified its claims, links, pricing and channel costs.
        </label>
        <button
          type="submit"
          disabled={create.isPending || !query.data?.channels.length}
          className="rounded-full bg-primary px-4 py-2 text-xs text-primary-foreground"
        >
          Authorize exact reply
        </button>
      </form>
      {(query.error || create.error || disable.error) && (
        <p role="alert" className="text-xs text-destructive">
          {(query.error || create.error || disable.error)?.message}
        </p>
      )}
      {query.data?.rules.map((r) => (
        <article key={r.id} className="rounded-lg border border-border p-3 text-xs space-y-2">
          <p className="font-semibold">
            {r.channel} ·{" "}
            {r.enabled
              ? "Authorized until " + new Date(r.expires_at).toLocaleDateString()
              : "Disabled"}
          </p>
          <p>Question: {r.trigger_text}</p>
          <p className="whitespace-pre-wrap break-words">{r.reply_text}</p>
          {r.enabled && (
            <button
              type="button"
              disabled={disable.isPending}
              onClick={() => disable.mutate(r.id)}
              className="text-destructive underline"
            >
              Disable rule
            </button>
          )}
        </article>
      ))}
    </details>
  );
}
