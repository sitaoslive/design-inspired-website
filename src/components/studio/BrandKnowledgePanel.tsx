import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  getBrandKnowledgeFn,
  saveBrandKnowledgeFn,
  getBrandKnowledgeSuggestionsFn,
} from "@/lib/brand-knowledge.functions";
import { knowledgeLayers, knowledgeLabels, type KnowledgeFact } from "@/domain/brand-knowledge";
const field = "mt-1 w-full rounded-lg border border-border bg-background p-2 text-sm";
type History = Awaited<ReturnType<typeof getBrandKnowledgeFn>>;
function KnowledgeEditor({
  brandId,
  history,
  onSaved,
}: {
  brandId?: string | undefined;
  history: History;
  onSaved: () => Promise<void>;
}) {
  const revision = history[0]?.revision ?? 0;
  const [facts, setFacts] = useState<KnowledgeFact[]>(history[0]?.facts ?? []);
  const [layer, setLayer] = useState<(typeof knowledgeLayers)[number]>("business");
  const [older, setOlder] = useState("");
  const current = facts.find((f) => f.layer === layer) ?? {
    layer,
    text: "",
    source: "",
    status: "suggested" as const,
  };
  const set = (patch: Partial<KnowledgeFact>) =>
    setFacts((prev) => [
      ...prev.filter((f) => f.layer !== layer),
      {
        ...current,
        ...(patch.text !== undefined || patch.source !== undefined
          ? { status: "suggested" as const }
          : {}),
        ...patch,
      },
    ]);
  const suggest = useMutation({
    mutationFn: async () =>
      getBrandKnowledgeSuggestionsFn({
        headers: await getConsoleAuthHeaders(),
        data: brandId ? { brandId } : {},
      }),
    onSuccess: (incoming) =>
      setFacts((prev) => [
        ...prev,
        ...incoming.filter((f) => !prev.some((p) => p.layer === f.layer)),
      ]),
  });
  const save = useMutation({
    mutationFn: async () =>
      saveBrandKnowledgeFn({
        headers: await getConsoleAuthHeaders(),
        data: {
          ...(brandId ? { brandId } : {}),
          revision,
          facts: facts.filter((f) => f.text.trim() || f.source.trim()),
        },
      }),
    onSuccess: onSaved,
  });
  return (
    <div className="space-y-3">
      <p className="text-sm">
        Revision {revision || "not saved"} ·{" "}
        {facts.filter((f) => f.status === "confirmed" && f.text.trim()).length}/12 confirmed layers
      </p>
      <div className="space-y-1">
        <button
          type="button"
          disabled={suggest.isPending || save.isPending}
          onClick={() => suggest.mutate()}
          className="rounded-full border border-primary px-3 py-2 text-xs text-primary"
        >
          {suggest.isPending ? "Reading saved evidence…" : "Suggest layers from my saved brand"}
        </button>
        <p className="text-xs text-muted-foreground">
          Fills empty layers only from existing records. Review and confirm before saving.
        </p>
        {suggest.isError && (
          <p role="alert" className="text-xs text-destructive">
            {suggest.error.message}
          </p>
        )}
        {suggest.isSuccess && (
          <p role="status" className="text-xs">
            Suggestions retrieved. Existing entries were preserved.
          </p>
        )}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {knowledgeLayers.map((k) => (
          <button
            type="button"
            key={k}
            onClick={() => setLayer(k)}
            className={
              "rounded-lg border p-2 text-xs text-left " +
              (layer === k ? "border-primary text-primary" : "border-border")
            }
          >
            {knowledgeLabels[k]}
            <span className="block text-muted-foreground">
              {facts.find((f) => f.layer === k)?.status ?? "Unknown"}
            </span>
          </button>
        ))}
      </div>
      <label className="block text-sm">
        {knowledgeLabels[layer]}
        <textarea
          rows={4}
          value={current.text}
          maxLength={1500}
          onChange={(e) => set({ text: e.target.value })}
          className={field}
          placeholder="Record what is known, or leave unknown."
        />
      </label>
      <label className="block text-sm">
        Evidence / source
        <input
          value={current.source}
          maxLength={500}
          onChange={(e) => set({ source: e.target.value })}
          className={field}
          placeholder="e.g. approved brand guidelines, interview, campaign report"
        />
      </label>
      <label className="block text-sm">
        Confidence
        <select
          value={current.status}
          onChange={(e) => {
            const value = e.target.value;
            if (value === "suggested" || value === "confirmed") set({ status: value });
          }}
          className={field}
        >
          <option value="suggested">Suggestion — do not use automatically</option>
          <option value="confirmed">Confirmed by me — use in creative context</option>
        </select>
      </label>
      <button
        type="button"
        onClick={() => setFacts((prev) => prev.filter((f) => f.layer !== layer))}
        className="text-xs underline"
      >
        Clear this layer
      </button>
      <div>
        <button
          type="button"
          disabled={save.isPending || facts.some((f) => !!f.text.trim() !== !!f.source.trim())}
          onClick={() => save.mutate()}
          className="rounded-full bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50"
        >
          Save all knowledge layers
        </button>
      </div>
      {save.isError && (
        <p role="alert" className="text-xs text-destructive">
          {save.error.message}
        </p>
      )}
      {history.length > 1 && (
        <details className="rounded-lg border border-border p-3">
          <summary className="cursor-pointer text-sm">Revision history</summary>
          <label className="block text-xs">
            View prior revision
            <select value={older} onChange={(e) => setOlder(e.target.value)} className={field}>
              <option value="">Select revision</option>
              {history.slice(1).map((h) => (
                <option key={h.revision} value={h.revision}>
                  v{h.revision} · {new Date(h.createdAt).toLocaleString()}
                </option>
              ))}
            </select>
          </label>
          {history
            .find((h) => String(h.revision) === older)
            ?.facts.map((f) => (
              <div key={f.layer} className="mt-2 text-xs border-t border-border pt-2">
                <strong>
                  {knowledgeLabels[f.layer]} · {f.status}
                </strong>
                <p className="whitespace-pre-wrap">{f.text}</p>
                <p>Source: {f.source}</p>
              </div>
            ))}
          {older && (
            <button
              type="button"
              onClick={() => {
                const h = history.find((h) => String(h.revision) === older);
                if (h) setFacts(h.facts);
              }}
              className="text-xs underline mt-2"
            >
              Load this revision into editor (save to create new revision)
            </button>
          )}
        </details>
      )}
    </div>
  );
}
export function BrandKnowledgePanel({ brandId }: { brandId?: string | undefined }) {
  const qc = useQueryClient(),
    key = ["brand-knowledge", brandId ?? "primary"];
  const query = useQuery({
    queryKey: key,
    queryFn: async () =>
      getBrandKnowledgeFn({
        headers: await getConsoleAuthHeaders(),
        data: brandId ? { brandId } : {},
      }),
  });
  return (
    <section className="rounded-xl border border-border bg-card p-4 space-y-3">
      <h3 className="font-display text-xl">Trinity DNA 3.0 · Knowledge</h3>
      <p className="text-xs text-muted-foreground">
        Record evidence-based facts and creative preferences across your business. Only facts you
        confirm enter the shared creative context. Leave unknowns blank. Review performance evidence
        and lessons here after campaigns.
      </p>
      {query.isPending && <p role="status">Loading knowledge…</p>}
      {query.isError && (
        <p role="alert" className="text-destructive text-sm">
          {query.error.message}
        </p>
      )}
      {query.data && (
        <KnowledgeEditor
          key={(brandId ?? "primary") + ":" + (query.data[0]?.revision ?? 0)}
          brandId={brandId}
          history={query.data}
          onSaved={async () => {
            await qc.invalidateQueries({ queryKey: key });
          }}
        />
      )}
    </section>
  );
}
