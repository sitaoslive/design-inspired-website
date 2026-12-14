import { BrandKnowledgePanel } from "./BrandKnowledgePanel";
import { CustomerIntelligencePanel } from "./CustomerIntelligencePanel";
import { BrandMaterialsPanel } from "./BrandMaterialsPanel";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import { saveCustomerBrandFn, linkCustomerProjectBrandFn } from "@/lib/customer-brands.functions";
import type { CustomerBrand } from "@/lib/customer-brands.server";
import type { CustomerProjectRow } from "@/lib/customer-projects.server";
import { buildDiscovery } from "@/domain/adaptive-onboarding";
const field = "mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm";
const btn =
  "rounded-full bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50";
function BrandEditor({ brand, onSaved }: { brand?: CustomerBrand; onSaved: () => void }) {
  const [industry, setIndustry] = useState(brand?.industry ?? "other");
  const [answers, setAnswers] = useState<Record<string, string>>(brand?.discovery?.answers ?? {});
  const questions = buildDiscovery(industry, answers).questions.filter(
    (q) => !["business_name", "audience", "tone"].includes(q.id),
  );
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: async (f: FormData) => {
      const val = (key: string) => {
        const value = f.get(key);
        return typeof value === "string" ? value.trim() : "";
      };
      return saveCustomerBrandFn({
        headers: await getConsoleAuthHeaders(),
        data: {
          ...(brand ? { id: brand.id } : {}),
          brand_name: val("name"),
          audience: val("audience"),
          tone: val("tone"),
          colors: val("colors"),
          visual_style: val("style"),
          references_notes: val("notes"),
          industry,
          answers,
        },
      });
    },
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["customer-brands"] }),
        qc.invalidateQueries({ queryKey: ["customer-workspace-extras"] }),
      ]);
      onSaved();
    },
  });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(new FormData(e.currentTarget));
      }}
      className="space-y-3"
    >
      <fieldset disabled={save.isPending} className="space-y-3 disabled:opacity-60">
        <div className="grid gap-3 sm:grid-cols-2">
          {[
            { key: "name", label: "Brand name", initial: brand?.brand_name ?? "" },
            { key: "audience", label: "Ideal audience", initial: brand?.audience ?? "" },
            { key: "tone", label: "Tone of voice", initial: brand?.tone ?? "" },
            { key: "colors", label: "Brand colors", initial: brand?.colors ?? "" },
            { key: "style", label: "Visual style", initial: brand?.visual_style ?? "" },
            { key: "notes", label: "Reference notes", initial: brand?.references_notes ?? "" },
          ].map((f) => (
            <label key={f.key} className="text-xs">
              {f.label}
              <input
                name={f.key}
                defaultValue={f.initial}
                required={f.key === "name"}
                className={field}
              />
            </label>
          ))}
        </div>
        <label className="block text-xs">
          Industry
          <input
            value={industry}
            onChange={(e) => setIndustry(e.target.value)}
            required
            maxLength={160}
            className={field}
          />
        </label>
        <p className="text-sm font-semibold">Make this brand personal</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {questions.map((q) => (
            <label key={q.id} className="text-xs">
              {q.label}
              <textarea
                rows={2}
                maxLength={2000}
                value={answers[q.id] ?? ""}
                onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                className={field}
              />
            </label>
          ))}
        </div>
        <button className={btn}>{save.isPending ? "Saving…" : "Save brand profile"}</button>
      </fieldset>
      {save.isError && (
        <p role="alert" className="text-destructive text-xs">
          {save.error.message}
        </p>
      )}
      {save.isSuccess && (
        <p role="status" className="text-primary text-xs">
          Brand saved.
        </p>
      )}
    </form>
  );
}
export function CustomerBrandLibrary({
  brands,
  projects,
  error,
  loading,
}: {
  brands: CustomerBrand[];
  projects: CustomerProjectRow[];
  error?: string | undefined;
  loading: boolean;
}) {
  const [adding, setAdding] = useState(false);
  const [selected, setSelected] = useState("");
  const qc = useQueryClient();
  const link = useMutation({
    mutationFn: async (input: { projectId: string; brandId: string }) =>
      linkCustomerProjectBrandFn({ headers: await getConsoleAuthHeaders(), data: input }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["customer-projects"] }),
  });
  const brand = brands.find((b) => b.id === selected);
  const matching = brand
    ? projects.filter(
        (p) =>
          !p.brand_id &&
          p.brand_name.trim().toLowerCase() === brand.brand_name.trim().toLowerCase(),
      )
    : [];
  return (
    <section className="mt-6 rounded-2xl border border-border bg-card p-6 space-y-4">
      <p className="eyebrow">— Brand library</p>
      <h2 className="font-display text-3xl">Manage additional brands</h2>
      <p className="text-sm text-muted-foreground">
        Keep your primary Brand DNA above. Create separate profiles for other businesses or clients.
        Select the correct brand when creating a project or standalone studio deliverable.
      </p>
      {loading && <p role="status">Loading brands…</p>}
      {error && (
        <p role="alert" className="text-destructive text-xs">
          {error}
        </p>
      )}
      {!loading && !error && (
        <>
          <div className="flex flex-wrap gap-2">
            {brands.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => {
                  setAdding(false);
                  setSelected(b.id);
                  link.reset();
                }}
                className={`rounded-full border px-4 py-2 text-sm ${selected === b.id ? "border-primary text-primary" : "border-border"}`}
              >
                {b.brand_name}
              </button>
            ))}
            <button
              type="button"
              className={btn}
              onClick={() => {
                setAdding(true);
                setSelected("");
              }}
            >
              + New brand
            </button>
          </div>
          {adding && <BrandEditor key="new" onSaved={() => setAdding(false)} />}
          {brand && (
            <>
              <BrandEditor key={brand.id} brand={brand} onSaved={() => {}} />
              <BrandMaterialsPanel key={brand.id + "-materials"} brandId={brand.id} />
              <BrandKnowledgePanel key={brand.id + "-knowledge"} brandId={brand.id} />
              <CustomerIntelligencePanel
                key={brand.id + "-intelligence"}
                brandId={brand.id}
                brandName={brand.brand_name}
              />
              {matching.length > 0 && (
                <div className="space-y-2 border-t border-border pt-3">
                  <h3 className="text-sm font-semibold">Link matching existing projects</h3>
                  {matching.map((p) => (
                    <div key={p.id} className="flex items-center justify-between gap-2 text-sm">
                      <span>{p.title}</span>
                      <button
                        type="button"
                        className={btn}
                        disabled={link.isPending}
                        onClick={() => link.mutate({ projectId: p.id, brandId: brand.id })}
                      >
                        Link project
                      </button>
                    </div>
                  ))}
                  <p className="text-xs text-muted-foreground">
                    Prior unlinked assets stay separate; future generation uses this profile.
                  </p>
                  {link.isError && (
                    <p role="alert" className="text-destructive text-xs">
                      {link.error.message}
                    </p>
                  )}
                </div>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
