import {
  typographyFrame,
  typographyStyleSchema,
  type TextCue,
  type TypographyStyle,
} from "@/domain/animated-typography";

export function drawAnimatedTypography(
  ctx: CanvasRenderingContext2D,
  cues: readonly TextCue[],
  timeMs: number,
  rawStyle: TypographyStyle,
) {
  const style = typographyStyleSchema.parse(rawStyle);
  const frame = typographyFrame(cues, timeMs, style.motion);
  if (!frame) return;
  let size = 70,
    lines: string[] = [];
  for (; size >= 32; size -= 2) {
    ctx.font = "800 " + size + "px " + style.font + ", Arial, sans-serif";
    lines = [];
    let line = "";
    for (const word of frame.text.trim().split(/\s+/)) {
      const next = line ? line + " " + word : word;
      if (line && ctx.measureText(next).width > 760) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    if (line) lines.push(line);
    if (lines.length <= 4 && lines.every((l) => ctx.measureText(l).width <= 760)) break;
  }
  if (size < 32) throw new Error("Overlay cannot fit the mobile safe area. Shorten the copy.");
  const lineHeight = size * 1.13,
    height = lines.length * lineHeight + 60,
    top = 1350 - height + frame.offset;
  ctx.save();
  try {
    ctx.globalAlpha = frame.opacity;
    ctx.fillStyle = "#090909";
    ctx.fillRect(80, top, 840, height);
    ctx.fillStyle = style.accent;
    ctx.fillRect(80, top, 9, height);
    ctx.beginPath();
    ctx.rect(105, top, 790 * frame.reveal, height);
    ctx.clip();
    ctx.fillStyle = style.foreground;
    ctx.textBaseline = "top";
    ctx.textAlign = "left";
    lines.forEach((line, i) => ctx.fillText(line, 110, top + 30 + i * lineHeight));
  } finally {
    ctx.restore();
  }
}
