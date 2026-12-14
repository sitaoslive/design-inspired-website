import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import { readHqBrandFn, saveHqBrandFn } from "@/lib/hq-brand.functions";
import {
  knowledgeLabels,
  knowledgeLayers,
  knowledgeFactsSchema,
  type KnowledgeFact,
} from "@/domain/brand-knowledge";
import { TRINITY_BRAND_PRESET } from "@/domain/trinity-brand-profile";

export function HqBrandPanel() {
  const qc = useQueryClient();
  const [draft, setDraft] = useState<{ revision: number; facts: KnowledgeFact[] }>();
  const [confirmed, setConfirmed] = useState(false);
  const query = useQuery({
    queryKey: ["hq-brand"],
    queryFn: async () => readHqBrandFn({ headers: await getConsoleAuthHeaders() }),
    retry: false,
  });
  const save = useMutation({
    mutationFn: async () => {
      if (!draft || !confirmed) throw new Error("Review brand identity before saving");
      return saveHqBrandFn({
        headers: await getConsoleAuthHeaders(),
        data: {
          revision: draft.revision,
          facts: knowledgeFactsSchema.parse(draft.facts),
          confirmed: true,
        },
      });
    },
    onSuccess: async () => {
      setDraft(undefined);
      setConfirmed(false);
      await qc.invalidateQueries({ queryKey: ["hq-brand"] });
    },
  });
  const facts = draft?.facts ?? query.data?.facts ?? [];
  function edit(layer: KnowledgeFact["layer"], text: string, status: KnowledgeFact["status"]) {
    if (!query.data) return;
    const rest = facts.filter((f) => f.layer !== layer);
    setDraft({
      revision: draft?.revision ?? query.data.revision,
      facts: text.trim()
        ? [...rest, { layer, text, status, source: "Founder-approved brand identity editor" }]
        : rest,
    });
    setConfirmed(false);
  }
  return (
    <section className="rounded-2xl border border-primary/30 bg-card p-5 space-y-4">
      <header>
        <p className="eyebrow">— Brand operating system</p>
        <h2 className="text-2xl font-semibold">Teach Trinity who we are.</h2>
        <p className="text-sm text-muted-foreground">
          One versioned primary brand knowledge profile for your own studio and HQ intelligence.
          Customer brands remain separate. Only confirmed entries inform generation.
        </p>
      </header>
      {query.isError && (
        <p role="alert" className="text-sm">
          Bind HQ and apply brand knowledge migrations first.
        </p>
      )}
      {query.data && (
        <>
          {!query.data.primaryReady && (
            <p role="alert" className="text-sm text-destructive">
              First save your Primary Brand DNA in Account. The confirmed knowledge profile uses
              that existing brand record.
            </p>
          )}
          <p className="text-xs">
            Saved revision {query.data.revision} ·{" "}
            {query.data.facts.filter((f) => f.status === "confirmed").length} confirmed layers
          </p>
          <button
            type="button"
            className="border rounded-lg px-3 py-2 text-sm"
            onClick={() => {
              const existing = new Set(facts.map((f) => f.layer));
              setDraft({
                revision: draft?.revision ?? query.data.revision,
                facts: [...facts, ...TRINITY_BRAND_PRESET.filter((f) => !existing.has(f.layer))],
              });
              setConfirmed(false);
            }}
          >
            Load Trinity starting identity (suggestions)
          </button>
          {knowledgeLayers.map((layer) => {
            const f = facts.find((x) => x.layer === layer);
            return (
              <div key={layer} className="space-y-1">
                <label className="block text-sm font-semibold">
                  {knowledgeLabels[layer]}
                  <textarea
                    rows={3}
                    maxLength={1500}
                    className="block w-full rounded-lg border bg-background p-2 font-normal"
                    value={f?.text ?? ""}
                    onChange={(e) => edit(layer, e.target.value, "suggested")}
                  />
                </label>
                <label className="text-xs flex gap-2">
                  <input
                    type="checkbox"
                    disabled={!f?.text.trim()}
                    checked={f?.status === "confirmed"}
                    onChange={(e) =>
                      edit(layer, f?.text ?? "", e.target.checked ? "confirmed" : "suggested")
                    }
                  />
                  Confirmed by owner
                </label>
              </div>
            );
          })}
          <p className="text-xs text-muted-foreground">
            For private logos, product photos, PDFs and additional brands, use Account → Brand DNA
            and reference materials. Uploading a reference alone does not confirm its
            interpretation.
          </p>
          <a href="/account" className="text-sm text-primary underline">
            Open brand materials and customer brand library
          </a>
          <label className="flex gap-2 text-sm">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            I reviewed this version and authorize its use as brand context.
          </label>
          <button
            type="button"
            disabled={!draft || !confirmed || !query.data.primaryReady || save.isPending}
            onClick={() => save.mutate()}
            className="rounded-full bg-primary px-4 py-2 text-primary-foreground disabled:opacity-50"
          >
            Save brand identity
          </button>
          {save.isError && (
            <p role="alert" className="text-sm text-destructive">
              {save.error.message}
            </p>
          )}
        </>
      )}
    </section>
  );
}
