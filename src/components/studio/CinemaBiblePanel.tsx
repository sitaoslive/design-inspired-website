import { CinemaAssemblyPanel } from "./CinemaAssemblyPanel";
import { CinemaRenderPanel } from "./CinemaRenderPanel";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  createCustomerBibleFn,
  listCinemaPlansFn,
  saveCinemaSceneFn,
  listBrandMaterialsFn,
} from "@/lib/studios.functions";
import type { CinemaScene } from "@/domain/cinema-plan";
const field = "w-full rounded-xl border border-border bg-background p-3 text-sm";
const button =
  "rounded-full bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50";
function SceneEditor({
  scene,
  bibleId,
  revision,
  refresh,
}: {
  scene: CinemaScene;
  bibleId: string;
  revision: number;
  refresh: () => Promise<void>;
}) {
  const [prompt, setPrompt] = useState(scene.prompt),
    [duration, setDuration] = useState(scene.durationSec);
  const save = useMutation({
    mutationFn: async (approved: boolean) =>
      saveCinemaSceneFn({
        headers: await getConsoleAuthHeaders(),
        data: {
          bibleId,
          sceneNumber: scene.sceneNumber,
          revision,
          prompt,
          durationSec: duration,
          approved,
        },
      }),
    onSuccess: refresh,
  });
  return (
    <div className="rounded-xl border border-border bg-background p-4 space-y-2">
      <h4 className="font-semibold">
        {scene.sceneNumber}. {scene.title}
      </h4>
      <p className="text-xs text-muted-foreground">
        {scene.status === "approved" ? "Storyboard approved" : "Storyboard needs review"} · Not a
        rendered scene
      </p>
      <label className="block text-xs">
        Shot direction
        <textarea
          rows={5}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          className={field}
        />
      </label>
      <label className="block text-xs">
        Duration (seconds)
        <input
          type="number"
          min={1}
          max={60}
          value={duration}
          onChange={(e) => setDuration(Number(e.target.value))}
          className={field}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="rounded-full border px-3 py-2 text-xs"
          disabled={save.isPending}
          onClick={() => save.mutate(false)}
        >
          Save draft
        </button>
        <button
          type="button"
          className={button}
          disabled={save.isPending}
          onClick={() => save.mutate(true)}
        >
          Approve storyboard scene
        </button>
      </div>
      {save.isError && (
        <p role="alert" className="text-xs text-destructive">
          {save.error.message}
        </p>
      )}
    </div>
  );
}
export function CinemaBiblePanel({
  brandId,
  serviceAllowanceRemaining = null,
}: {
  brandId?: string | undefined;
  serviceAllowanceRemaining?: number | null;
}) {
  const qc = useQueryClient(),
    data = brandId ? { brandId } : {},
    key = ["cinema-plans", brandId ?? "primary"];
  const [title, setTitle] = useState(""),
    [brief, setBrief] = useState(""),
    [ratio, setRatio] = useState<"16:9" | "9:16" | "1:1">("16:9"),
    [selected, setSelected] = useState(""),
    [refs, setRefs] = useState<string[]>([]);
  const [identity, setIdentity] = useState({
    characterIdentity: "",
    productIdentity: "",
    environment: "",
    lighting: "",
    colorGrading: "",
    cameraLanguage: "",
  });
  const plans = useQuery({
    queryKey: key,
    queryFn: async () => listCinemaPlansFn({ headers: await getConsoleAuthHeaders(), data }),
  });
  const materials = useQuery({
    queryKey: ["brand-materials", brandId ?? "primary"],
    queryFn: async () => listBrandMaterialsFn({ headers: await getConsoleAuthHeaders(), data }),
  });
  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: key });
  };
  const create = useMutation({
    mutationFn: async () =>
      createCustomerBibleFn({
        headers: await getConsoleAuthHeaders(),
        data: {
          ...data,
          title: title.trim() || "Commercial storyboard",
          brief,
          aspectRatio: ratio,
          visualIdentity: identity,
          referenceIds: refs,
        },
      }),
    onSuccess: async (r) => {
      setSelected(r.id);
      await refresh();
    },
  });
  const active = plans.data?.find((p) => p.id === selected);
  return (
    <section className="rounded-2xl border border-border bg-card p-5 space-y-4">
      <p className="eyebrow">— Cinema production workspace</p>
      <h2 className="font-display text-2xl">Your film storyboard</h2>
      <p className="text-sm text-muted-foreground">
        Build an editable four-scene production draft from your brief and selected reference
        observations. This local planning step uses no AI tokens. It does not render video.
      </p>
      {plans.isPending && <p role="status">Loading saved plans…</p>}
      {plans.isError && (
        <p role="alert" className="text-destructive text-sm">
          {plans.error.message}
        </p>
      )}
      <label className="block text-sm">
        Open saved plan
        <select value={selected} onChange={(e) => setSelected(e.target.value)} className={field}>
          <option value="">New film</option>
          {plans.data?.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title}
            </option>
          ))}
        </select>
      </label>
      {!active && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate();
          }}
          className="space-y-3"
        >
          <label className="block text-sm">
            Film title
            <input value={title} onChange={(e) => setTitle(e.target.value)} className={field} />
          </label>
          <label className="block text-sm">
            What should this film achieve?
            <textarea
              required
              minLength={5}
              maxLength={4000}
              rows={4}
              value={brief}
              onChange={(e) => setBrief(e.target.value)}
              className={field}
            />
          </label>
          <label className="block text-sm">
            Format
            <select
              value={ratio}
              onChange={(e) => {
                const value = e.target.value;
                if (value === "16:9" || value === "9:16" || value === "1:1") setRatio(value);
              }}
              className={field}
            >
              <option value="16:9">Landscape</option>
              <option value="9:16">Vertical</option>
              <option value="1:1">Square</option>
            </select>
          </label>
          <details>
            <summary className="cursor-pointer text-sm">Advanced creative direction</summary>
            <div className="grid gap-2 sm:grid-cols-2">
              {Object.entries(identity).map(([k, v]) => (
                <label key={k} className="block text-xs">
                  {k.replace(/([A-Z])/g, " $1")}
                  <input
                    maxLength={300}
                    value={v}
                    onChange={(e) => setIdentity((prev) => ({ ...prev, [k]: e.target.value }))}
                    className={field}
                  />
                </label>
              ))}
            </div>
          </details>
          <h3 className="font-semibold text-sm">Visual references (optional)</h3>
          {materials.isError && (
            <p role="alert" className="text-xs text-destructive">
              {materials.error.message}
            </p>
          )}
          {materials.data
            ?.filter((f) => f.profile)
            .map((f) => (
              <label key={f.profile!.id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={refs.includes(f.profile!.id)}
                  disabled={refs.length >= 6 && !refs.includes(f.profile!.id)}
                  onChange={(e) =>
                    setRefs((prev) =>
                      e.target.checked
                        ? [...prev, f.profile!.id]
                        : prev.filter((id) => id !== f.profile!.id),
                    )
                  }
                />
                {f.name}
              </label>
            ))}
          <button
            className={button}
            disabled={create.isPending || plans.isError || plans.isPending}
          >
            {create.isPending ? "Saving…" : "Create storyboard"}
          </button>
          {create.isError && (
            <p role="alert" className="text-destructive text-sm">
              {create.error.message}
            </p>
          )}
        </form>
      )}
      {active && (
        <>
          <h3 className="font-semibold">
            {active.title} · {active.aspectRatio}
          </h3>
          <p className="text-sm">
            {active.scenes.filter((s) => s.status === "approved").length}/{active.scenes.length}{" "}
            storyboard scenes approved · {active.scenes.reduce((sum, s) => sum + s.durationSec, 0)}{" "}
            seconds planned
          </p>
          <p className="text-xs text-muted-foreground">
            {active.referenceIds.length} saved reference associations. Render approved scenes below,
            then assemble your selected clips locally.
          </p>
          <div className="grid gap-3 md:grid-cols-2">
            {active.scenes.map((scene) => (
              <SceneEditor
                key={active.id + ":" + active.revision + ":" + scene.sceneNumber}
                scene={scene}
                bibleId={active.id}
                revision={active.revision}
                refresh={refresh}
              />
            ))}
          </div>
          <CinemaRenderPanel
            key={active.id + ":" + active.revision}
            bibleId={active.id}
            revision={active.revision}
            scenes={active.scenes}
            serviceAllowanceRemaining={serviceAllowanceRemaining}
          />
          <CinemaAssemblyPanel
            key={active.id + ":" + active.revision}
            scenes={active.scenes}
            aspectRatio={active.aspectRatio}
            title={active.title}
          />
        </>
      )}
    </section>
  );
}
