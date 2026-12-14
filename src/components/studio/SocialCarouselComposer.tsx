import { useState } from "react";
import { inspectRaster } from "@/domain/social-render";
import type { SocialPackage } from "@/domain/social-production";

type Carousel = Extract<SocialPackage["assets"][number], { format: "instagram_carousel" }>;
const WIDTH = 1080;
const HEIGHT = 1350;

function fitLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
  size: number,
  minSize: number,
  weight: number,
) {
  for (let px = size; px >= minSize; px -= 2) {
    ctx.font = weight + " " + px + "px Archivo, Inter, Arial, sans-serif";
    const lines: string[] = [];
    let line = "";
    for (const word of text.trim().split(/\s+/)) {
      if (ctx.measureText(word).width > maxWidth) {
        if (line) lines.push(line);
        lines.push(word);
        line = "";
        continue;
      }
      const candidate = line ? line + " " + word : word;
      if (ctx.measureText(candidate).width > maxWidth) {
        if (line) lines.push(line);
        line = word;
      } else line = candidate;
    }
    if (line) lines.push(line);
    if (lines.length <= maxLines && lines.every((l) => ctx.measureText(l).width <= maxWidth))
      return { lines, px };
  }
  throw new Error("Copy cannot fit safely; shorten the slide headline or supporting text.");
}
function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function SocialCarouselComposer({ asset }: { asset: Carousel }) {
  const [files, setFiles] = useState<Record<number, File>>({});
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [accent, setAccent] = useState("#FF6A00");
  const [jpeg, setJpeg] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function exportSlide(slide: Carousel["slides"][number]) {
    const file = files[slide.number];
    if (!file) throw new Error("Select an approved visual for slide " + slide.number);
    if (
      !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
      file.size > 20 * 1024 * 1024
    )
      throw new Error("Use a JPG, PNG or WebP under 20 MB.");
    const image = await createImageBitmap(file);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = WIDTH;
      canvas.height = HEIGHT;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas not supported");
      const quality = inspectRaster({
        width: image.width,
        height: image.height,
        expectedWidth: WIDTH,
        expectedHeight: HEIGHT,
      });
      if (image.width < WIDTH || image.height < HEIGHT)
        throw new Error("Slide " + slide.number + ": " + quality.issues.join("; "));
      const scale = Math.max(WIDTH / image.width, HEIGHT / image.height);
      const w = image.width * scale,
        h = image.height * scale;
      ctx.drawImage(image, (WIDTH - w) / 2, (HEIGHT - h) / 2, w, h);
      // A near-opaque editorial panel guarantees readable white copy independent of source imagery.
      ctx.fillStyle = "#090909";
      ctx.fillRect(0, 850, WIDTH, 500);
      const fade = ctx.createLinearGradient(0, 700, 0, 850);
      fade.addColorStop(0, "rgba(9,9,9,0)");
      fade.addColorStop(1, "#090909");
      ctx.fillStyle = fade;
      ctx.fillRect(0, 700, WIDTH, 150);
      ctx.fillStyle = accent;
      ctx.fillRect(72, 884, 9, 74);
      ctx.fillStyle = "#FCFCFC";
      ctx.textBaseline = "top";
      const headline = fitLines(ctx, slide.headline, 900, 3, 72, 42, 800);
      ctx.font = "800 " + headline.px + "px Archivo, Inter, Arial, sans-serif";
      let y = 884;
      for (const l of headline.lines) {
        ctx.fillText(l, 108, y);
        y += headline.px * 1.06;
      }
      if (slide.supportingCopy.trim()) {
        const copy = fitLines(ctx, slide.supportingCopy, 900, 4, 32, 23, 400);
        ctx.font = "400 " + copy.px + "px Inter, Arial, sans-serif";
        ctx.fillStyle = "#E5E5E5";
        y += 20;
        for (const l of copy.lines) {
          if (y + copy.px > 1240) throw new Error("Slide copy exceeds safe area");
          ctx.fillText(l, 108, y);
          y += copy.px * 1.2;
        }
      }
      ctx.fillStyle = "#E5E5E5";
      ctx.font = "500 24px Inter, Arial, sans-serif";
      ctx.fillText(
        String(slide.number).padStart(2, "0") +
          " / " +
          String(asset.slides.length).padStart(2, "0"),
        72,
        1270,
      );
      ctx.textAlign = "right";
      ctx.fillText(slide.number < asset.slides.length ? "SWIPE  →" : "END", 1008, 1270);
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error("Image export failed"))),
          jpeg ? "image/jpeg" : "image/png",
          0.95,
        ),
      );
      download(
        blob,
        "trinity-slide-" + String(slide.number).padStart(2, "0") + (jpeg ? ".jpg" : ".png"),
      );
      setNotes((n) => ({
        ...n,
        [slide.number]:
          "Exported 1080×1350 " +
          (jpeg ? "JPEG. " : "PNG. ") +
          (quality.passed ? "Dimensions passed." : quality.issues.join("; ")) +
          " Review subject, crop, rights and typography before publishing.",
      }));
    } finally {
      image.close();
    }
  }
  return (
    <details className="rounded-xl border border-border p-4 text-sm">
      <summary className="cursor-pointer font-semibold">
        Compose publish-ready carousel images · no AI token cost
      </summary>
      <p className="mt-2 text-muted-foreground">
        Upload the approved visual for each slide. This local composer applies a high-contrast
        editorial layout; it does not generate images or assess creative aesthetics. No file is
        uploaded to a server.
      </p>
      <label className="mt-3 flex items-center gap-2">
        Accent <input type="color" value={accent} onChange={(e) => setAccent(e.target.value)} />
      </label>
      <label className="block text-xs">
        <input
          type="checkbox"
          checked={jpeg}
          disabled={busy}
          onChange={(e) => setJpeg(e.target.checked)}
        />{" "}
        JPEG for Instagram (otherwise PNG)
      </label>
      {asset.slides.map((slide) => (
        <div className="mt-3 rounded-lg border border-border p-3 space-y-2" key={slide.number}>
          <p className="font-semibold">
            {slide.number}. {slide.headline}
          </p>
          <input
            aria-label={"Approved visual for slide " + slide.number}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) setFiles((prev) => ({ ...prev, [slide.number]: f }));
            }}
          />
          <button
            className="block rounded-lg border border-primary px-3 py-2 disabled:opacity-50"
            type="button"
            disabled={!files[slide.number] || busy}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                await document.fonts.ready;
                await exportSlide(slide);
              } catch (e) {
                setError(e instanceof Error ? e.message : "Export failed");
              } finally {
                setBusy(false);
              }
            }}
          >
            Export slide {jpeg ? "JPEG" : "PNG"}
          </button>
          {notes[slide.number] && (
            <p className="text-xs text-muted-foreground">{notes[slide.number]}</p>
          )}
        </div>
      ))}
      {error && (
        <p role="alert" className="mt-2 text-destructive">
          {error}
        </p>
      )}
    </details>
  );
}
