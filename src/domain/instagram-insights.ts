import { z } from "zod";

const count = z
  .union([z.number(), z.string().regex(/^\d+$/)])
  .transform(Number)
  .pipe(z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER));
const optionalCount = count.nullish().transform((value) => value ?? null);

export const instagramProfileSchema = z.object({
  account_id: z.string().regex(/^\d{1,40}$/),
  username: z.string().regex(/^[a-zA-Z0-9._]{1,30}$/),
  followers_count: optionalCount,
  media_count: optionalCount,
});

export const instagramDailySchema = z.object({
  account_id: z.string().regex(/^\d{1,40}$/),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  views: optionalCount,
  likes: optionalCount,
  comments: optionalCount,
});

export function parseInstagramProfile(raw: unknown, account: string) {
  const rows = z.object({ data: z.array(instagramProfileSchema).length(1) }).parse(raw).data;
  const profile = rows[0];
  if (!profile || profile.account_id !== account) throw new Error("Account mismatch");
  return profile;
}

export function parseInstagramDaily(raw: unknown, account: string, from: string, to: string) {
  const rows = z.object({ data: z.array(instagramDailySchema).max(7) }).parse(raw).data;
  const seen = new Set<string>();
  for (const row of rows) {
    if (row.account_id !== account || row.date < from || row.date > to || seen.has(row.date))
      throw new Error("Invalid insights scope");
    seen.add(row.date);
  }
  return rows.toSorted((a, b) => a.date.localeCompare(b.date));
}

export const instagramSnapshotSchema = z.object({
  account_id: z.string(),
  last_attempt_at: z.string(),
  profile: instagramProfileSchema.nullable(),
  profile_at: z.string().nullable(),
  daily: z.array(instagramDailySchema).max(7).nullable(),
  daily_at: z.string().nullable(),
  profile_error: z.string().nullable(),
  insights_error: z.string().nullable(),
});
