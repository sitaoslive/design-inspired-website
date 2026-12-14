import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { FileText, Loader2, Sparkles, Upload, X } from "lucide-react";
import { useState, type ChangeEvent, type FormEvent } from "react";
import { generatePlan } from "@/lib/plan.functions";
import {
  AUTO_STUDIO,
  IMAGE_TYPES,
  MAX_FILES,
  MAX_FILE_BYTES,
  TEXT_TYPES,
  planInputSchema,
  type PlanInput,
} from "@/lib/plan-schema";
import { studioMatchCopy, studios } from "@/lib/site-content";
import { trackClientEvent } from "@/lib/error-reporting";
import { PlanResultView } from "./PlanResultView";

type Ref = PlanInput["references"][number];

function readFile(file: File): Promise<Ref> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => {
      const result = reader.result;
      if (typeof result === "string")
        resolve({ name: file.name, type: file.type || "text/plain", content: result });
      else reject(new Error(`Couldn't read ${file.name}`));
    });
    reader.addEventListener("error", () => reject(new Error(`Couldn't read ${file.name}`)));
    if (IMAGE_TYPES.includes(file.type)) reader.readAsDataURL(file);
    else reader.readAsText(file);
  });
}

export function PlanBuilder({ initialStudio }: { initialStudio: string }) {
  const [brand, setBrand] = useState("");
  const [goals, setGoals] = useState("");
  const [studio, setStudio] = useState(initialStudio);
  const [refs, setRefs] = useState<Ref[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const run = useServerFn(generatePlan);
  const mutation = useMutation({ mutationFn: (data: PlanInput) => run({ data }) });

  async function onFiles(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    setFormError(null);
    const accepted: File[] = [];
    for (const f of files) {
      const ok =
        IMAGE_TYPES.includes(f.type) || TEXT_TYPES.includes(f.type) || f.name.endsWith(".md");
      if (!ok) {
        setFormError(`${f.name}: only PNG, JPG, WEBP, TXT or MD files.`);
        continue;
      }
      if (f.size > MAX_FILE_BYTES) {
        setFormError(`${f.name} is over 4 MB.`);
        continue;
      }
      accepted.push(f);
    }
    const room = MAX_FILES - refs.length;
    if (accepted.length > room) setFormError(`You can add up to ${MAX_FILES} references.`);
    try {
      const read = await Promise.all(accepted.slice(0, Math.max(0, room)).map(readFile));
      setRefs((r) => [...r, ...read]);
      if (read.length > 0) {
        const images = read.filter((f) => IMAGE_TYPES.includes(f.type)).length;
        trackClientEvent("project.planner_reference_uploaded", {
          file_count: read.length,
          image_count: images,
          text_count: read.length - images,
        });
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Couldn't read that file.");
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const parsed = planInputSchema.safeParse({ brand, goals, studio, references: refs });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? "Check the form.");
      return;
    }
    setFormError(null);
    trackClientEvent("project.planner_started", {
      studio: parsed.data.studio,
      reference_count: parsed.data.references.length,
    });
    mutation.mutate(parsed.data, {
      onSuccess: (res) => {
        if (res.plan) {
          trackClientEvent("project.planner_completed", {
            studio: parsed.data.studio,
            reference_count: parsed.data.references.length,
            phase_count: res.plan.phases.length,
          });
        }
      },
    });
  }

  const result = mutation.data;
  if (result?.plan) return <PlanResultView plan={result.plan} onReset={() => mutation.reset()} />;

  const serverError = mutation.error
    ? "We couldn't reach the planner. Please try again."
    : result?.error;
  const busy = mutation.isPending;

  return (
    <form onSubmit={onSubmit} className="space-y-12">
      <fieldset disabled={busy} className="space-y-12">
        <div>
          <label htmlFor="brand" className="eyebrow">
            01 — Brand or project name
          </label>
          <input
            id="brand"
            value={brand}
            onChange={(e) => setBrand(e.target.value)}
            placeholder="e.g. Nomad Coffee Roasters"
            className="mt-3 w-full border-b border-border bg-transparent py-3 text-2xl outline-hidden focus:border-primary"
          />
        </div>
        <div>
          <label htmlFor="goals" className="eyebrow">
            02 — What do you want to achieve?
          </label>
          <textarea
            id="goals"
            value={goals}
            onChange={(e) => setGoals(e.target.value)}
            rows={5}
            placeholder="Launch our new single-origin range with a cinematic product film and social campaign aimed at young urban coffee lovers…"
            className="mt-3 w-full rounded-2xl border border-border bg-card p-4 outline-hidden focus:border-primary"
          />
        </div>
        <div>
          <p className="eyebrow" id="studio-label">
            03 — Preferred AI studio
          </p>
          <p className="mt-2 text-sm text-muted-foreground">{studioMatchCopy.help}</p>
          <div
            role="radiogroup"
            aria-labelledby="studio-label"
            className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
          >
            <button
              type="button"
              role="radio"
              aria-checked={studio === AUTO_STUDIO}
              onClick={() => setStudio(AUTO_STUDIO)}
              className={`rounded-2xl border p-4 text-left transition ${studio === AUTO_STUDIO ? "border-primary bg-primary/10" : "border-border bg-card hover:border-primary/60"}`}
            >
              <span className="text-xs uppercase tracking-widest text-muted-foreground">
                {studioMatchCopy.automaticTag}
              </span>
              <span
                className={`mt-2 block font-semibold ${studio === AUTO_STUDIO ? "text-primary" : ""}`}
              >
                {AUTO_STUDIO}
              </span>
            </button>
            {studios.map((s) => {
              const active = s.name === studio;
              return (
                <button
                  type="button"
                  role="radio"
                  aria-checked={active}
                  key={s.name}
                  onClick={() => setStudio(s.name)}
                  className={`rounded-2xl border p-4 text-left transition ${active ? "border-primary bg-primary/10" : "border-border bg-card hover:border-primary/60"}`}
                >
                  <span className="text-xs uppercase tracking-widest text-muted-foreground">
                    {s.tag}
                  </span>
                  <span className={`mt-2 block font-semibold ${active ? "text-primary" : ""}`}>
                    {s.name}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        <div>
          <p className="eyebrow">04 — Reference materials (optional)</p>
          <p className="mt-2 text-sm text-muted-foreground">
            Mood images, product photos, brand guidelines or a brief. Up to {MAX_FILES} files, 4 MB
            each.
          </p>
          <label className="mt-4 flex cursor-pointer flex-col items-center gap-2 rounded-2xl border border-dashed border-border p-8 text-center transition hover:border-primary">
            <Upload className="size-6 text-primary" />
            <span className="font-semibold">Upload references</span>
            <span className="text-xs text-muted-foreground">PNG, JPG, WEBP, TXT, MD</span>
            <input
              type="file"
              multiple
              accept=".png,.jpg,.jpeg,.webp,.txt,.md,image/*,text/plain"
              className="sr-only"
              onChange={(e) => void onFiles(e)}
            />
          </label>
          {refs.length > 0 && (
            <ul className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
              {refs.map((r, i) => (
                <li
                  key={`${r.name}-${i}`}
                  className="relative overflow-hidden rounded-2xl border border-border bg-card"
                >
                  {IMAGE_TYPES.includes(r.type) ? (
                    <img
                      src={r.content}
                      alt={r.name}
                      className="aspect-square w-full object-cover"
                    />
                  ) : (
                    <div className="grid aspect-square place-items-center">
                      <FileText className="size-8 text-muted-foreground" />
                    </div>
                  )}
                  <p className="truncate p-2 text-xs">{r.name}</p>
                  <button
                    type="button"
                    aria-label={`Remove ${r.name}`}
                    onClick={() => setRefs((all) => all.filter((_, j) => j !== i))}
                    className="absolute right-2 top-2 rounded-full bg-background/80 p-1 hover:text-primary"
                  >
                    <X className="size-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </fieldset>

      {(formError ?? serverError) && (
        <p
          role="alert"
          className="rounded-2xl border border-destructive/60 bg-destructive/10 p-4 text-sm"
        >
          {formError ?? serverError}
        </p>
      )}

      <button
        type="submit"
        disabled={busy}
        className="inline-flex items-center gap-3 rounded-full bg-primary px-8 py-4 text-sm font-bold uppercase tracking-[0.2em] text-primary-foreground shadow-glow transition hover:bg-primary-glow disabled:opacity-70"
      >
        {busy ? <Loader2 className="size-5 animate-spin" /> : <Sparkles className="size-5" />}
        {busy ? "Your Creative Director is planning…" : "Create my project plan"}
      </button>
      {busy && <p className="text-sm text-muted-foreground">This usually takes under a minute.</p>}
    </form>
  );
}
