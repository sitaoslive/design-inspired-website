import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Film, RefreshCw } from "lucide-react";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import { createCustomerBibleFn, regenerateCustomerSceneFn } from "@/lib/studios.functions";

interface SceneItem {
  sceneNumber: number;
  title: string;
  prompt: string;
  durationSec: number;
  startFrameRef?: string | undefined;
  endFrameRef?: string | undefined;
  status: string;
  rejectionReason?: string | undefined;
}

export function CinemaBiblePanel() {
  const [title, setTitle] = useState("");
  const [aspectRatio, setAspectRatio] = useState<"16:9" | "9:16" | "1:1">("16:9");
  const [brief, setBrief] = useState("");
  const [characterIdentity, setCharacterIdentity] = useState("");
  const [productIdentity, setProductIdentity] = useState("");
  const [environment, setEnvironment] = useState("");
  const [lighting, setLighting] = useState("Anamorphic warm key light, deep shadows");
  const [colorGrading, setColorGrading] = useState("Trinity dark obsidian & amber highlights");
  const [cameraLanguage, setCameraLanguage] = useState("35mm slow dolly push-in");

  const [bibleId, setBibleId] = useState<string | null>(null);
  const [scenes, setScenes] = useState<SceneItem[]>([]);
  const [regenUsed, setRegenUsed] = useState(0);
  const [regenBudget, setRegenBudget] = useState(3);
  const [feedbackByScene, setFeedbackByScene] = useState<Record<number, string>>({});

  const createMut = useMutation({
    mutationFn: async () => {
      const headers = await getConsoleAuthHeaders();
      return createCustomerBibleFn({
        data: {
          title: title.trim() || "Commercial Production Bible",
          aspectRatio,
          brief: brief.trim(),
          visualIdentity: {
            characterIdentity,
            productIdentity,
            environment,
            lighting,
            colorGrading,
            cameraLanguage,
          },
        },
        headers,
      });
    },
    onSuccess: (res) => {
      setBibleId(res.id);
      setScenes(res.scenes);
      setRegenUsed(0);
    },
  });

  const regenMut = useMutation({
    mutationFn: async (sceneNumber: number) => {
      if (!bibleId) {
        throw new Error("Create a production bible first.");
      }
      const headers = await getConsoleAuthHeaders();
      return regenerateCustomerSceneFn({
        data: {
          bibleId,
          sceneNumber,
          feedback: feedbackByScene[sceneNumber] ?? "Tighten continuity and lighting match",
        },
        headers,
      });
    },
    onSuccess: (res) => {
      setScenes(res.scenes);
      setRegenUsed(res.regenerationsUsed);
      setRegenBudget(res.regenerationBudget);
    },
  });

  function onCreate(e: FormEvent) {
    e.preventDefault();
    if (!brief.trim()) return;
    createMut.mutate();
  }

  return (
    <div className="rounded-2xl border border-border bg-card p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="eyebrow">— Cinema Continuity Engine</p>
          <h2 className="font-display text-2xl">Production Bible &amp; Scene Continuity</h2>
        </div>
        {bibleId && (
          <span className="rounded-full border border-border bg-background px-3 py-1 font-mono text-xs text-muted-foreground">
            Regenerations: {regenUsed} / {regenBudget}
          </span>
        )}
      </div>

      <form onSubmit={onCreate} className="grid gap-4 md:grid-cols-2">
        <input
          type="text"
          placeholder="Campaign / Commercial Title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="rounded-xl border border-border bg-background px-4 py-2.5 text-sm"
        />
        <div className="flex gap-2">
          {(["16:9", "9:16", "1:1"] as const).map((ratio) => (
            <button
              key={ratio}
              type="button"
              onClick={() => setAspectRatio(ratio)}
              className={`flex-1 rounded-xl border px-3 py-2 font-mono text-xs ${
                aspectRatio === ratio
                  ? "border-primary bg-primary/15 text-primary"
                  : "border-border text-muted-foreground"
              }`}
            >
              {ratio}
            </button>
          ))}
        </div>

        <input
          type="text"
          placeholder="Character identity (wardrobe, features)"
          value={characterIdentity}
          onChange={(e) => setCharacterIdentity(e.target.value)}
          className="rounded-xl border border-border bg-background px-4 py-2.5 text-sm"
        />
        <input
          type="text"
          placeholder="Product identity (materials, finish, scale)"
          value={productIdentity}
          onChange={(e) => setProductIdentity(e.target.value)}
          className="rounded-xl border border-border bg-background px-4 py-2.5 text-sm"
        />
        <input
          type="text"
          placeholder="Environment / location"
          value={environment}
          onChange={(e) => setEnvironment(e.target.value)}
          className="rounded-xl border border-border bg-background px-4 py-2.5 text-sm"
        />
        <input
          type="text"
          placeholder="Lighting &amp; color grading"
          value={`${lighting} · ${colorGrading}`}
          onChange={(e) => {
            setLighting(e.target.value);
            setColorGrading("");
          }}
          className="rounded-xl border border-border bg-background px-4 py-2.5 text-sm"
        />
        <input
          type="text"
          placeholder="Camera language"
          value={cameraLanguage}
          onChange={(e) => setCameraLanguage(e.target.value)}
          className="md:col-span-2 rounded-xl border border-border bg-background px-4 py-2.5 text-sm"
        />
        <textarea
          required
          rows={3}
          placeholder="Commercial brief &amp; scene beats…"
          value={brief}
          onChange={(e) => setBrief(e.target.value)}
          className="md:col-span-2 rounded-xl border border-border bg-background px-4 py-3 text-sm"
        />

        {createMut.isError && (
          <p className="md:col-span-2 text-sm text-destructive">{createMut.error.message}</p>
        )}

        <div className="md:col-span-2">
          <button
            type="submit"
            disabled={createMut.isPending}
            className="inline-flex items-center gap-2 rounded-full bg-primary px-6 py-2.5 text-xs font-bold uppercase tracking-widest text-primary-foreground shadow-glow hover:bg-primary-glow disabled:opacity-60"
          >
            <Film className="size-4" />
            {createMut.isPending ? "Building Production Bible…" : "Generate Production Bible"}
          </button>
        </div>
      </form>

      {regenMut.isError && <p className="text-sm text-destructive">{regenMut.error.message}</p>}

      {scenes.length > 0 && (
        <div className="grid gap-4 md:grid-cols-2">
          {scenes.map((scene) => (
            <div
              key={scene.sceneNumber}
              className="rounded-xl border border-border bg-background p-4 space-y-3"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs text-primary">
                  SCENE {scene.sceneNumber} · {scene.title} · {scene.durationSec}s
                </span>
                <span className="font-mono text-[11px] uppercase text-muted-foreground">
                  {scene.status}
                </span>
              </div>
              <p className="text-sm">{scene.prompt}</p>
              {(scene.startFrameRef || scene.endFrameRef) && (
                <p className="font-mono text-[11px] text-muted-foreground">
                  Frames: {scene.startFrameRef ?? "start"} → {scene.endFrameRef ?? "end"}
                </p>
              )}
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Targeted regeneration feedback…"
                  value={feedbackByScene[scene.sceneNumber] ?? ""}
                  onChange={(e) =>
                    setFeedbackByScene((prev) => ({
                      ...prev,
                      [scene.sceneNumber]: e.target.value,
                    }))
                  }
                  className="flex-1 rounded-lg border border-border bg-card px-3 py-1.5 text-xs"
                />
                <button
                  type="button"
                  disabled={regenMut.isPending || regenUsed >= regenBudget}
                  onClick={() => regenMut.mutate(scene.sceneNumber)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs hover:border-primary disabled:opacity-50"
                >
                  <RefreshCw className="size-3.5" />
                  Regenerate
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
