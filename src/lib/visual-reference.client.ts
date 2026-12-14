import { sampleVisualProfile } from "@/domain/visual-reference";
export async function analyzeLocalImage(file: File) {
  const image = await createImageBitmap(file);
  try {
    if (image.width > 20000 || image.height > 20000)
      throw new Error("Image dimensions exceed supported range");
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 96 / Math.max(image.width, image.height));
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Image sampling unavailable");
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return sampleVisualProfile(
      ctx.getImageData(0, 0, canvas.width, canvas.height).data,
      image.width,
      image.height,
    );
  } finally {
    image.close();
  }
}
