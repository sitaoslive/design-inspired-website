export const MAX_ASSEMBLY_BYTES = 150 * 1024 * 1024;
export const MAX_ASSEMBLY_SECONDS = 120;
export function assemblySize(aspectRatio: string): { width: number; height: number } {
  if (aspectRatio === "9:16") return { width: 720, height: 1280 };
  if (aspectRatio === "1:1") return { width: 720, height: 720 };
  if (aspectRatio === "16:9") return { width: 1280, height: 720 };
  throw new Error("Unsupported film aspect ratio");
}
export function validateAssemblyFiles(files: readonly { size: number; type: string }[]) {
  if (!files.length || files.length > 12) throw new Error("Choose between 1 and 12 clips");
  if (
    files.some(
      (f) =>
        !Number.isSafeInteger(f.size) ||
        f.size <= 0 ||
        !["video/mp4", "video/webm", "video/quicktime"].includes(f.type),
    )
  )
    throw new Error("Choose nonempty MP4, WebM or MOV video files");
  if (files.reduce((sum, f) => sum + f.size, 0) > MAX_ASSEMBLY_BYTES)
    throw new Error("Combined source files must be under 150 MB");
}
export function fitClip(w: number, h: number, targetW: number, targetH: number) {
  if (![w, h, targetW, targetH].every((n) => Number.isFinite(n) && n > 0))
    throw new Error("Invalid video dimensions");
  const scale = Math.min(targetW / w, targetH / h);
  return {
    x: (targetW - w * scale) / 2,
    y: (targetH - h * scale) / 2,
    width: w * scale,
    height: h * scale,
  };
}
