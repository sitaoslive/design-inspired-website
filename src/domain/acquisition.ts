import { z } from "zod";
const https = z
  .string()
  .url()
  .max(500)
  .refine((s) => {
    try {
      const u = new URL(s);
      return u.protocol === "https:" && !u.username && !u.password;
    } catch {
      return false;
    }
  });
export const acquisitionRowSchema = z
  .object({
    company: z.string().trim().min(1).max(200),
    domain: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9][a-z0-9.-]+\.[a-z]{2,}$/)
      .max(253),
    email: z.string().trim().toLowerCase().email().max(320),
    sourceUrl: https,
    contactSourceUrl: https,
    segment: z.enum(["ecommerce", "local_premium", "launch_startup", "agency", "saas"]),
    offerCode: z
      .string()
      .regex(/^[a-z][a-z0-9_]+$/)
      .max(60),
    opportunity: z.string().trim().min(10).max(1000),
    designScore: z.number().int().min(1).max(5),
    opportunityScore: z.number().int().min(1).max(5),
    rationale: z.string().trim().min(10).max(2000),
  })
  .strict();
export const acquisitionRowsSchema = z.array(acquisitionRowSchema).min(1).max(50);
export const acquisitionColumns = [
  "company",
  "domain",
  "email",
  "sourceUrl",
  "contactSourceUrl",
  "segment",
  "offerCode",
  "opportunity",
  "designScore",
  "opportunityScore",
  "rationale",
] as const;
export function parseAcquisitionPaste(raw: string) {
  if (raw.length > 200000) throw new Error("Batch is too large");
  if (raw.trim().startsWith("[")) return acquisitionRowsSchema.parse(JSON.parse(raw));
  const [header, ...lines] = raw.trim().split(/\r?\n/);
  if (header !== acquisitionColumns.join("\t"))
    throw new Error("Paste tab-separated spreadsheet rows with the exact header");
  return acquisitionRowsSchema.parse(
    lines
      .filter((l) => l.trim())
      .map((line) => {
        const cells = line.split("\t");
        if (cells.length !== acquisitionColumns.length)
          throw new Error("Each row must have 11 columns");
        return Object.fromEntries(
          acquisitionColumns.map((k, i) => [
            k,
            k === "designScore" || k === "opportunityScore" ? Number(cells[i]) : cells[i],
          ]),
        );
      }),
  );
}

export function scoreProspectQualification(input: {
  designScore: number;
  opportunityScore: number;
  offerSegment: string;
  prospectSegment: string;
  priceUsdCents: number;
  estimatedInternalCostCents: number | null;
}) {
  const cost = input.estimatedInternalCostCents;
  const fitScore =
    cost === null
      ? 2
      : cost >= input.priceUsdCents
        ? 1
        : input.offerSegment === input.prospectSegment
          ? 5
          : 4;
  const total = input.designScore + input.opportunityScore + fitScore;
  const profitable = cost !== null && cost < input.priceUsdCents;
  return {
    fitScore,
    total,
    profitable,
    qualified: total >= 11 && fitScore >= 4 && profitable,
  };
}
