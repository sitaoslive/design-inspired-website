import { useEffect, useRef, useState } from "react";
import { assembleCinemaClips, supportedAssemblyMime } from "@/lib/cinema-assembly";
import type { CinemaScene } from "@/domain/cinema-plan";
export function CinemaAssemblyPanel({
  scenes,
  aspectRatio,
  title,
}: {
  scenes: CinemaScene[];
  aspectRatio: string;
  title: string;
}) {
  const [files, setFiles] = useState<Record<number, File>>({});
  const [busy, setBusy] = useState(false),
    [progress, setProgress] = useState(""),
    [error, setError] = useState(""),
    [result, setResult] = useState<string | null>(null);
  const [supported, setSupported] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    setSupported(!!supportedAssemblyMime());
    return () => {
      mounted.current = false;
      abort.current?.abort();
    };
  }, []);
  useEffect(
    () => () => {
      if (result) URL.revokeObjectURL(result);
    },
    [result],
  );
  const ordered = scenes.toSorted((a, b) => a.sceneNumber - b.sceneNumber);
  const ready =
    ordered.length > 0 &&
    ordered.length <= 12 &&
    ordered.every((s) => s.status === "approved" && !!files[s.sceneNumber]);
  const start = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setError("");
    setResult(null);
    const controller = new AbortController();
    abort.current = controller;
    try {
      const blob = await assembleCinemaClips(
        ordered.map((s) => files[s.sceneNumber]!),
        aspectRatio,
        controller.signal,
        (p) => {
          if (mounted.current) setProgress(p);
        },
      );
      if (mounted.current) {
        setResult(URL.createObjectURL(blob));
        setProgress("Export complete.");
      }
    } catch (e) {
      if (mounted.current) {
        setError(e instanceof Error ? e.message : "Could not export the film.");
        setProgress("");
      }
    } finally {
      if (mounted.current) setBusy(false);
      abort.current = null;
    }
  };
  return (
    <section className="rounded-xl border border-border bg-background p-4 space-y-3">
      <h3 className="font-semibold">Assemble final film</h3>
      <p className="text-sm text-muted-foreground">
        Download the clips you want to use from render history, then choose one file for each
        approved scene. Trinity joins them in storyboard order locally and exports a 720p WebM with
        source audio. No AI credits or uploads. Maximum 12 clips, 150 MB total and 2 minutes of
        actual video. This is a straight-cut export, not a professional color or audio finishing
        pipeline.
      </p>
      {!supported && (
        <p className="text-xs text-muted-foreground">
          A compatible browser with WebM recording and Web Audio is required.
        </p>
      )}
      {ordered.map((s) => (
        <label key={s.sceneNumber} className="block rounded-lg border border-border p-3 text-sm">
          {s.sceneNumber}. {s.title} {s.status !== "approved" && " · Approve storyboard first"}
          <input
            type="file"
            accept="video/mp4,video/webm,video/quicktime"
            disabled={busy || s.status !== "approved"}
            onChange={(e) => {
              const f = e.target.files?.[0];
              setResult(null);
              setFiles((prev) => {
                const next = { ...prev };
                if (f) next[s.sceneNumber] = f;
                else delete next[s.sceneNumber];
                return next;
              });
            }}
            className="block w-full text-xs mt-2"
          />
          {files[s.sceneNumber] && (
            <span className="text-xs text-muted-foreground">{files[s.sceneNumber]?.name}</span>
          )}
        </label>
      ))}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={!ready || busy || !supported}
          onClick={() => void start()}
          className="rounded-full bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50"
        >
          {busy ? "Assembling…" : "Export final film"}
        </button>
        {busy && (
          <button
            type="button"
            onClick={() => abort.current?.abort()}
            className="rounded-full border border-border px-4 py-2 text-xs"
          >
            Cancel export
          </button>
        )}
      </div>
      {progress && (
        <p role="status" className="text-xs">
          {progress}
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      {result && (
        <div className="space-y-2">
          <video controls playsInline src={result} className="w-full rounded-xl" />
          <a
            href={result}
            download={
              (title.replace(/[^a-z0-9_-]/gi, "_").slice(0, 80) || "trinity-film") + ".webm"
            }
            className="inline-block rounded-full bg-primary px-4 py-2 text-xs text-primary-foreground"
          >
            Save final video
          </a>
          <p className="text-xs text-muted-foreground">
            Save the exported video before leaving this page; the local preview is temporary.
          </p>
        </div>
      )}
    </section>
  );
}
