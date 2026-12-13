import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { LifeBuoy, Send } from "lucide-react";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import { submitSupportInquiryFn } from "@/lib/studios.functions";

export function CustomerSupportPanel({ defaultEmail }: { defaultEmail?: string | undefined }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState(defaultEmail ?? "");
  const [topic, setTopic] = useState("studio_workflow");
  const [message, setMessage] = useState("");
  const [sentOk, setSentOk] = useState(false);

  const mut = useMutation({
    mutationFn: async () => {
      const headers = await getConsoleAuthHeaders();
      return submitSupportInquiryFn({
        data: {
          name: name.trim() || "Workspace Member",
          email: email.trim(),
          topic,
          message: message.trim(),
        },
        headers,
      });
    },
    onSuccess: () => {
      setMessage("");
      setSentOk(true);
    },
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!email.trim() || message.trim().length < 5) return;
    mut.mutate();
  }

  return (
    <div className="mt-10 rounded-2xl border border-border bg-card p-6 space-y-4">
      <div className="flex items-center gap-2">
        <LifeBuoy className="size-4 text-primary" />
        <h2 className="font-display text-2xl">Workspace Support &amp; Billing Help</h2>
      </div>
      <form onSubmit={handleSubmit} className="grid gap-3 md:grid-cols-3">
        <input
          type="text"
          placeholder="Your name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="rounded-xl border border-border bg-background px-3 py-2 text-sm"
        />
        <input
          type="email"
          required
          placeholder="Email address"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="rounded-xl border border-border bg-background px-3 py-2 text-sm"
        />
        <select
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          className="rounded-xl border border-border bg-background px-3 py-2 text-sm"
        >
          <option value="studio_workflow">Studio Production</option>
          <option value="billing_credits">Billing &amp; Credits</option>
          <option value="brand_dna">Trinity Brand DNA</option>
          <option value="technical_issue">Technical Issue</option>
        </select>
        <textarea
          required
          rows={2}
          minLength={5}
          placeholder="Describe your question or production request…"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          className="md:col-span-3 rounded-xl border border-border bg-background px-3 py-2 text-sm"
        />
        <div className="md:col-span-3 flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={mut.isPending}
            className="inline-flex items-center gap-2 rounded-full border border-primary px-5 py-2 text-xs font-bold uppercase tracking-wider text-primary hover:bg-primary/10 disabled:opacity-60"
          >
            <Send className="size-3.5" />
            {mut.isPending ? "Sending…" : "Send Support Request"}
          </button>
          {sentOk && (
            <span className="text-xs text-emerald-400">
              Support request logged. Our team will follow up shortly.
            </span>
          )}
          {mut.isError && <span className="text-xs text-destructive">{mut.error.message}</span>}
        </div>
      </form>
    </div>
  );
}
