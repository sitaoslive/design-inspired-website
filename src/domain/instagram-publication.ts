import { z } from "zod";

const id = z.string().regex(/^\d{1,40}$/);
const format = z.enum(["instagram_reel", "instagram_carousel"]);
export const instagramPlanSchema = z
  .object({
    assetId: z.string().uuid(),
    revision: z.number().int().positive(),
    assetIndex: z.number().int().min(0).max(5),
    accountId: id,
    format,
    caption: z.string().min(1).max(2200),
    concept: z.string().min(1).max(240),
    hook: z.string().min(1).max(240),
    objective: z.enum(["awareness", "consideration", "conversion", "retention"]),
    mediaUrls: z.array(z.string().url().max(2000)).min(1).max(10),
    altTexts: z.array(z.string().max(1000)).max(10),
    scheduledAt: z.string().datetime(),
    approvedAt: z.string().datetime(),
  })
  .strict()
  .refine((p) =>
    p.format === "instagram_reel"
      ? p.mediaUrls.length === 1 && p.altTexts.length === 0
      : p.mediaUrls.length >= 2 && p.altTexts.length === p.mediaUrls.length,
  );
export type InstagramPlan = z.infer<typeof instagramPlanSchema>;

export const instagramObservationSchema = z.object({
  windowHours: z.union([z.literal(24), z.literal(72), z.literal(168)]),
  capturedAt: z.string().datetime(),
  actualAgeHours: z.number().nonnegative(),
  reach: z.number().int().nonnegative().nullable(),
  shares: z.number().int().nonnegative().nullable(),
  saved: z.number().int().nonnegative().nullable(),
  views: z.number().int().nonnegative().nullable(),
});
export const instagramStateSchema = z
  .object({
    phase: z.enum(["children", "wait_children", "parent", "wait_parent", "publish", "published"]),
    children: z.array(id).max(10),
    readyChildren: z.number().int().min(0).max(10),
    containerId: id.nullable(),
    mediaId: id.nullable(),
    publishedAt: z.string().datetime().nullable(),
    polls: z.number().int().min(0).max(30),
    observations: z.array(instagramObservationSchema).max(3),
  })
  .strict();
export type InstagramState = z.infer<typeof instagramStateSchema>;
export type InstagramObservation = z.infer<typeof instagramObservationSchema>;

export function initialInstagramState(plan: InstagramPlan): InstagramState {
  return {
    phase: plan.format === "instagram_carousel" ? "children" : "parent",
    children: [],
    readyChildren: 0,
    containerId: null,
    mediaId: null,
    publishedAt: null,
    polls: 0,
    observations: [],
  };
}

export function approvedMediaUrl(value: string, hosts: readonly string[]) {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    url.hash ||
    !hosts.includes(url.hostname.toLowerCase())
  )
    throw new Error("Final media must use an administrator-approved public HTTPS host");
  return url.href;
}

export type InstagramCommand =
  | { kind: "create"; body: Record<string, string>; child: boolean }
  | { kind: "poll"; containerId: string; child: boolean }
  | { kind: "publish"; containerId: string };
export function nextInstagramCommand(plan: InstagramPlan, state: InstagramState): InstagramCommand {
  if (state.phase === "children") {
    const index = state.children.length;
    const url = plan.mediaUrls[index];
    if (!url || plan.format !== "instagram_carousel")
      throw new Error("Invalid carousel child state");
    return {
      kind: "create",
      child: true,
      body: { image_url: url, is_carousel_item: "true", alt_text: plan.altTexts[index] ?? "" },
    };
  }
  if (state.phase === "wait_children") {
    const containerId = state.children[state.readyChildren];
    if (!containerId) throw new Error("Missing child container");
    return { kind: "poll", child: true, containerId };
  }
  if (state.phase === "parent") {
    if (plan.format === "instagram_carousel") {
      if (
        state.children.length !== plan.mediaUrls.length ||
        state.readyChildren !== state.children.length
      )
        throw new Error("Carousel children not ready");
      return {
        kind: "create",
        child: false,
        body: { media_type: "CAROUSEL", children: state.children.join(","), caption: plan.caption },
      };
    }
    return {
      kind: "create",
      child: false,
      body: { media_type: "REELS", video_url: plan.mediaUrls[0]!, caption: plan.caption },
    };
  }
  if (!state.containerId) throw new Error("Missing parent container");
  if (state.phase === "wait_parent")
    return { kind: "poll", child: false, containerId: state.containerId };
  if (state.phase === "publish") return { kind: "publish", containerId: state.containerId };
  throw new Error("Already published");
}

export function advanceInstagramState(
  plan: InstagramPlan,
  state: InstagramState,
  command: InstagramCommand,
  response: { id?: string; status?: string },
  now: string,
): InstagramState {
  if (command.kind === "create") {
    const containerId = id.parse(response.id);
    if (command.child) {
      const children = [...state.children, containerId];
      return {
        ...state,
        children,
        phase: children.length === plan.mediaUrls.length ? "wait_children" : "children",
        polls: 0,
      };
    }
    return { ...state, containerId, phase: "wait_parent", polls: 0 };
  }
  if (command.kind === "publish")
    return {
      ...state,
      phase: "published",
      mediaId: id.parse(response.id),
      publishedAt: now,
      polls: 0,
    };
  if (response.status === "FINISHED") {
    if (command.child) {
      const readyChildren = state.readyChildren + 1;
      return {
        ...state,
        readyChildren,
        phase: readyChildren === state.children.length ? "parent" : "wait_children",
        polls: 0,
      };
    }
    return { ...state, phase: "publish", polls: 0 };
  }
  if (response.status !== "IN_PROGRESS" || state.polls >= 29)
    throw new Error("Container did not reach FINISHED; reconcile before retrying");
  return { ...state, polls: state.polls + 1 };
}

export function readInstagramMetric(raw: unknown): number | null {
  const shape = z.object({
    data: z.array(
      z.object({
        values: z.array(z.object({ value: z.unknown() })).optional(),
        total_value: z.object({ value: z.unknown() }).optional(),
      }),
    ),
  });
  const parsed = shape.safeParse(raw);
  if (!parsed.success) return null;
  const row = parsed.data.data[0];
  const value = row?.values?.[0]?.value ?? row?.total_value?.value;
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

export async function stableInstagramJobId(
  userId: string,
  assetId: string,
  revision: number,
  index: number,
) {
  const bytes = new Uint8Array(
    await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(
        JSON.stringify(["instagram-publication-v1", userId, assetId, revision, index]),
      ),
    ),
  );
  bytes[6] = ((bytes[6] ?? 0) & 15) | 80;
  bytes[8] = ((bytes[8] ?? 0) & 63) | 128;
  const h = Array.from(bytes.slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
  return (
    h.slice(0, 8) +
    "-" +
    h.slice(8, 12) +
    "-" +
    h.slice(12, 16) +
    "-" +
    h.slice(16, 20) +
    "-" +
    h.slice(20)
  );
}
