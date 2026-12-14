import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import { askHostedAgentFn, listCustomerHostedFn } from "@/lib/hosted-agent.functions";

export function HostedAgentPanel() {
  const q = useQuery({
    queryKey: ["my-hosted-agents"],
    queryFn: async () => listCustomerHostedFn({ headers: await getConsoleAuthHeaders() }),
  });
  const [selected, setSelected] = useState("");
  const [question, setQuestion] = useState("");
  const [requestId, setRequestId] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: async (data: { id: string; question: string; requestId: string }) =>
      askHostedAgentFn({ data, headers: await getConsoleAuthHeaders() }),
  });
  if (!q.data?.length) return null;
  const agent = q.data.find((a) => a.id === selected) ?? q.data[0];
  if (!agent) return null;
  return (
    <section className="space-y-3 rounded-2xl border border-primary/40 bg-card p-5">
      <h2 className="font-display text-2xl">Your business assistant</h2>
      <p className="text-xs text-muted-foreground">
        AI guidance from your approved business knowledge. No external actions. Limited allowance
        and access period.
      </p>
      <select
        value={agent.id}
        onChange={(e) => {
          setSelected(e.target.value);
          setRequestId(null);
          mutation.reset();
        }}
        className="block w-full rounded-lg border border-border bg-background p-2"
      >
        {q.data.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </select>
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          const id = requestId ?? crypto.randomUUID();
          setRequestId(id);
          mutation.mutate({ id: agent.id, question, requestId: id });
        }}
      >
        <textarea
          value={question}
          onChange={(e) => {
            setQuestion(e.target.value);
            setRequestId(null);
            mutation.reset();
          }}
          required
          maxLength={2000}
          placeholder="Ask about your business…"
          className="block w-full rounded-lg border border-border bg-background p-3"
        />
        <button
          type="submit"
          disabled={mutation.isPending}
          className="rounded-full bg-primary px-4 py-2 text-sm text-primary-foreground"
        >
          Ask assistant
        </button>
      </form>
      {mutation.error && (
        <p role="alert" className="text-sm text-destructive">
          {mutation.error.message}
        </p>
      )}
      {mutation.data && (
        <p className="whitespace-pre-wrap break-words rounded-xl border border-border p-4 text-sm">
          {mutation.data.answer}
        </p>
      )}
    </section>
  );
}
