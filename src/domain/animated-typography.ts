import { z } from "zod";

export const typographyStyleSchema = z.object({
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  foreground: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  font: z.enum(["Archivo", "Inter", "Arial"]),
  motion: z.enum(["rise", "reveal", "static"]),
});
export type TypographyStyle = z.infer<typeof typographyStyleSchema>;
export const defaultTypography: TypographyStyle = {
  accent: "#FF6A00",
  foreground: "#FCFCFC",
  font: "Archivo",
  motion: "rise",
};
export type TextCue = { startMs: number; endMs: number; text: string };
export function typographyFrame(
  cues: readonly TextCue[],
  timeMs: number,
  motion: TypographyStyle["motion"],
) {
  const cue = cues.find((c) => timeMs >= c.startMs && timeMs < c.endMs);
  if (!cue || !cue.text.trim()) return null;
  const elapsed = timeMs - cue.startMs,
    left = cue.endMs - timeMs;
  const ramp = Math.min(300, (cue.endMs - cue.startMs) / 4);
  const fraction = motion === "static" ? 1 : Math.max(0, Math.min(1, elapsed / ramp, left / ramp));
  const eased = 1 - (1 - fraction) ** 3;
  return {
    text: cue.text,
    opacity: eased,
    offset: motion === "rise" ? (1 - eased) * 42 : 0,
    reveal: motion === "reveal" ? eased : 1,
  };
}
export function validateTextCues(cues: readonly TextCue[], durationMs: number) {
  let cursor = 0;
  for (const cue of cues) {
    if (
      !Number.isSafeInteger(cue.startMs) ||
      !Number.isSafeInteger(cue.endMs) ||
      cue.startMs !== cursor ||
      cue.endMs <= cue.startMs ||
      cue.text.length > 160
    )
      throw new Error("Invalid typography timeline");
    cursor = cue.endMs;
  }
  if (cursor !== durationMs) throw new Error("Typography timeline must match the approved picture");
}
