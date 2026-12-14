import { defaultTypography, type TypographyStyle } from "@/domain/animated-typography";
import { useEffect, useRef, useState } from "react";
import { assembleCinemaClips, supportedAssemblyMime } from "@/lib/cinema-assembly";

export function SocialVideoAssemblyPanel({
  scenes,
}: {
  scenes: { number: number; startMs: number; endMs: number; overlay: string }[];
}) {
  const [files, setFiles] = useState<Record<number, File>>({});
  const [audio, setAudio] = useState<File>();
  const [typography, setTypography] = useState<TypographyStyle>(defaultTypography);
  const [preserveSourceAudio, setPreserveSourceAudio] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [supported, setSupported] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ url: string; mime: string }>();
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    setSupported(!!supportedAssemblyMime(true));
    return () => controller.current?.abort();
  }, []);
  useEffect(
    () => () => {
      if (result) URL.revokeObjectURL(result.url);
    },
    [result],
  );
  async function exportVideo() {
    if (busy || !confirmed || !scenes.every((s) => files[s.number])) return;
    const abort = new AbortController();
    controller.current = abort;
    setBusy(true);
    setError("");
    setResult(undefined);
    try {
      const blob = await assembleCinemaClips(
        scenes.map((s) => files[s.number]!),
        "9:16",
        abort.signal,
        setProgress,
        {
          durations: scenes.map((s) => (s.endMs - s.startMs) / 1000),
          overlays: scenes.map((s) => s.overlay),
          soundtrack: audio,
          typography,
          preserveSourceAudio: preserveSourceAudio && !audio,
        },
      );
      if (!abort.signal.aborted) setResult({ url: URL.createObjectURL(blob), mime: blob.type });
    } catch (e) {
      if (!abort.signal.aborted) setError(e instanceof Error ? e.message : "Export failed.");
    } finally {
      setBusy(false);
      setProgress("");
      controller.current = null;
    }
  }
  return (
    <section className="rounded-xl border border-border p-4 space-y-3">
      <h3 className="font-semibold">Final social edit · 1080 × 1920</h3>
      <p className="text-xs text-muted-foreground">
        Use the reviewed motion clips in storyboard order. Local finishing applies planned timing
        and text with an optional licensed master audio track. No AI credits. Keep the tab visible
        throughout the export.
      </p>
      {!supported && <p className="text-xs">A compatible desktop browser is required.</p>}
      {scenes.map((s) => (
        <label key={s.number} className="block text-sm">
          Scene {s.number} · {((s.endMs - s.startMs) / 1000).toFixed(1)}s
          <input
            className="block w-full text-xs"
            type="file"
            accept="video/*"
            disabled={busy}
            onChange={(e) => {
              const f = e.target.files?.[0];
              setFiles((prev) => {
                const next = { ...prev };
                if (f) next[s.number] = f;
                else delete next[s.number];
                return next;
              });
              setConfirmed(false);
              setResult(undefined);
            }}
          />
        </label>
      ))}
      <div className="grid gap-2 sm:grid-cols-3 text-sm">
        <label>
          Accent{" "}
          <input
            type="color"
            value={typography.accent}
            onChange={(e) => {
              setTypography((t) => ({ ...t, accent: e.target.value }));
              setConfirmed(false);
            }}
          />
        </label>
        <label>
          Font{" "}
          <select
            value={typography.font}
            onChange={(e) => {
              setTypography((t) => ({ ...t, font: e.target.value === "Archivo" ? "Archivo" : e.target.value === "Inter" ? "Inter" : "Arial" }));
              setConfirmed(false);
            }}
          >
            <option>Archivo</option>
            <option>Inter</option>
            <option>Arial</option>
          </select>
        </label>
        <label>
          Text motion{" "}
          <select
            value={typography.motion}
            onChange={(e) => {
              setTypography((t) => ({ ...t, motion: e.target.value === "rise" ? "rise" : e.target.value === "reveal" ? "reveal" : "static" }));
              setConfirmed(false);
            }}
          >
            <option value="rise">Editorial rise</option>
            <option value="reveal">Mask reveal</option>
            <option value="static">Static</option>
          </select>
        </label>
      </div>
      <label className="flex gap-2 text-xs">
        <input
          type="checkbox"
          checked={preserveSourceAudio}
          onChange={(e) => {
            setPreserveSourceAudio(e.target.checked);
            setConfirmed(false);
          }}
        />
        Preserve existing clip audio if no separate mix is chosen.
      </label>
      <label className="block text-sm">
        Optional final music / voiceover mix
        <input
          type="file"
          accept="audio/*"
          disabled={busy}
          className="block w-full text-xs"
          onChange={(e) => {
            setAudio(e.target.files?.[0]);
            setConfirmed(false);
            setResult(undefined);
          }}
        />
      </label>
      <label className="flex gap-2 text-xs">
        <input
          type="checkbox"
          checked={confirmed}
          disabled={busy}
          onChange={(e) => setConfirmed(e.target.checked)}
        />
        I reviewed the source clips and have rights to the media and audio.
      </label>
      <button
        type="button"
        className="rounded-full bg-primary px-4 py-2 text-xs text-primary-foreground disabled:opacity-50"
        disabled={!supported || busy || !confirmed || !scenes.every((s) => files[s.number])}
        onClick={() => void exportVideo()}
      >
        Export final vertical video
      </button>
      {busy && (
        <button type="button" className="ml-2 text-xs" onClick={() => controller.current?.abort()}>
          Cancel
        </button>
      )}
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
          <video controls playsInline src={result.url} className="max-h-96 rounded-lg" />
          <a
            href={result.url}
            download={result.mime === "video/mp4" ? "trinity-social.mp4" : "trinity-social.webm"}
            className="text-sm underline"
          >
            Save final video
          </a>
          <p className="text-xs text-muted-foreground">
            {result.mime === "video/mp4"
              ? "Review the final MP4 before hosting and publishing."
              : "WebM fallback: convert to a platform-compatible MP4 before Instagram publishing."}
          </p>
        </div>
      )}
    </section>
  );
}
