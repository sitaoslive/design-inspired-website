import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { buildDiscovery } from "@/domain/adaptive-onboarding";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import { saveBrandDiscoveryFn } from "@/lib/studios.functions";
import type { BrandDnaRow } from "@/lib/studios.server";

export function BrandDiscoveryPanel({ dna }: { dna: BrandDnaRow }) {
  const qc = useQueryClient();
  const [industry, setIndustry] = useState(dna.discovery?.industry ?? "other");
  const [answers, setAnswers] = useState<Record<string, string>>({
    business_name: dna.brand_name,
    audience: dna.audience,
    tone: dna.tone,
    ...dna.discovery?.answers,
  });
  const discovery = buildDiscovery(industry, answers);
  const save = useMutation({
    mutationFn: async () =>
      saveBrandDiscoveryFn({ headers: await getConsoleAuthHeaders(), data: { industry, answers } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["customer-workspace-extras"] }),
  });
  return (
    <section className="mt-6 rounded-2xl border border-border bg-card p-6 space-y-4">
      <p className="eyebrow">— Trinity DNA · Business discovery</p>
      <h2 className="font-display text-3xl">Make Trinity yours</h2>
      <p className="text-sm text-muted-foreground">
        Tell us about your business. Saved answers inform creative generation for this brand. You
        can save partial answers and return later.
      </p>
      <label className="block text-sm">
        Industry
        <input
          value={industry}
          maxLength={160}
          onChange={(e) => {
            setIndustry(e.target.value);
            save.reset();
          }}
          className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2"
        />
      </label>
      <p className="font-mono text-xs text-primary">
        {discovery.completionPct}% answered ·{" "}
        {discovery.ready ? "Required information complete" : "More information needed"}
      </p>
      <div className="grid gap-3 md:grid-cols-2">
        {discovery.questions.map((q) => (
          <label key={q.id} className="block text-sm">
            {q.label}
            {q.required ? " *" : ""}
            <textarea
              rows={2}
              maxLength={2000}
              value={answers[q.id] ?? ""}
              onChange={(e) => {
                setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }));
                save.reset();
              }}
              className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2"
            />
          </label>
        ))}
      </div>
      <button
        type="button"
        disabled={save.isPending || !industry.trim()}
        onClick={() => save.mutate()}
        className="rounded-full bg-primary px-6 py-3 text-xs font-bold uppercase tracking-widest text-primary-foreground disabled:opacity-50"
      >
        {save.isPending ? "Saving…" : "Save discovery"}
      </button>
      {save.isSuccess && (
        <p role="status" className="text-sm text-primary">
          Business discovery saved.
        </p>
      )}
      {save.isError && (
        <p role="alert" className="text-sm text-destructive">
          {save.error.message}
        </p>
      )}
    </section>
  );
}
