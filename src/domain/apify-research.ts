import { z } from "zod";

export const APIFY_SEARCH_ACTOR = "apify/google-search-scraper";
export const researchQuerySchema = z
  .string()
  .trim()
  .min(3)
  .max(240)
  .refine(
    (v) =>
      !Array.from(v).some((ch) => ch.charCodeAt(0) < 32) &&
      v.split(/\s+/).length <= 32 &&
      !/https?:\/\/|@|\b(?:password|api[_ -]?key|token|cookie)\b/i.test(v),
    "Enter one public market-research search phrase, without credentials or personal contact details.",
  );
export const researchPurposeSchema = z.enum([
  "market",
  "product",
  "competition",
  "business",
  "content",
]);
export const researchEvidenceSchema = z
  .array(
    z.object({
      title: z.string().max(180),
      url: z.string().url().max(1000),
      snippet: z.string().max(400),
    }),
  )
  .max(20);
export type ResearchEvidence = z.infer<typeof researchEvidenceSchema>;
const object = z.record(z.string(), z.unknown());
function clean(v: unknown, max: number) {
  return typeof v === "string"
    ? v
        .replace(/<[^>]*>/g, " ")
        .split("")
        .map((ch) => (ch.charCodeAt(0) < 32 ? " " : ch))
        .join("")
        .replace(/\b[^\s@]+@[^\s@]+\.[a-z]{2,}\b/gi, "[contact removed]")
        .trim()
        .slice(0, max)
    : "";
}
export function extractResearchEvidence(raw: unknown, limit: number): ResearchEvidence {
  if (!Array.isArray(raw)) throw new Error("Unexpected research dataset");
  const seen = new Set<string>();
  const out: ResearchEvidence = [];
  for (const page of raw.slice(0, 3)) {
    const data = object.safeParse(page);
    if (!data.success || !Array.isArray(data.data["organicResults"])) continue;
    for (const result of data.data["organicResults"].slice(0, 50)) {
      const item = object.safeParse(result);
      if (!item.success) continue;
      const title = clean(item.data["title"], 180);
      const rawUrl = item.data["url"];
      if (!title || typeof rawUrl !== "string" || rawUrl.length > 1000) continue;
      let url: URL;
      try {
        url = new URL(rawUrl);
      } catch {
        continue;
      }
      if (
        url.protocol !== "https:" ||
        url.username ||
        url.password ||
        url.port ||
        !url.hostname.includes(".") ||
        /^(localhost|127\.|10\.|192\.168\.|169\.254\.)/.test(url.hostname)
      )
        continue;
      url.hash = "";
      // Keep the public source path, not tracking or potentially identifying query parameters.
      url.search = "";
      if (seen.has(url.href)) continue;
      seen.add(url.href);
      out.push({
        title,
        url: url.href,
        snippet: clean(item.data["description"] ?? item.data["snippet"], 400),
      });
      if (out.length >= Math.min(20, Math.max(1, limit))) return researchEvidenceSchema.parse(out);
    }
  }
  return researchEvidenceSchema.parse(out);
}
