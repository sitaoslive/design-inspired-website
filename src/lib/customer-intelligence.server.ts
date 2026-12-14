import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getConsoleAdminClient } from "@/services/supabase-console.server";
import { requireCustomerUserId } from "./customer-auth.server";

export const customerIntelligenceProfileSchema = z.object({
  business: z.string().trim().max(2500).default(""),
  brand: z.string().trim().max(2500).default(""),
  audience: z.string().trim().max(2500).default(""),
  product: z.string().trim().max(2500).default(""),
  creative: z.string().trim().max(2500).default(""),
  marketing: z.string().trim().max(2500).default(""),
  performance: z.string().trim().max(2500).default(""),
  commercial: z.string().trim().max(2500).default(""),
  experience: z.string().trim().max(2500).default(""),
});
export type CustomerIntelligenceProfile = z.infer<typeof customerIntelligenceProfileSchema>;
const emptyProfile = customerIntelligenceProfileSchema.parse({});
type IntelligenceDimension = keyof CustomerIntelligenceProfile;
const intelligenceDimensions: IntelligenceDimension[] = [
  "business",
  "brand",
  "audience",
  "product",
  "creative",
  "marketing",
  "performance",
  "commercial",
  "experience",
];
export type CustomerIntelligenceJsonValue =
  | string
  | number
  | boolean
  | null
  | CustomerIntelligenceJsonValue[]
  | { [key: string]: CustomerIntelligenceJsonValue };
export type CustomerIntelligenceJsonObject = {
  [key: string]: CustomerIntelligenceJsonValue;
};

type IntelligenceEvent = {
  signal_type: string;
  dimension: string;
  signal: unknown;
  provenance: string;
  confidence: number | null;
  project_id: string | null;
  created_at: string;
};

function toJsonValue(value: unknown): CustomerIntelligenceJsonValue | undefined {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (Array.isArray(value)) {
    return value
      .map(toJsonValue)
      .filter((entry): entry is CustomerIntelligenceJsonValue => entry !== undefined);
  }
  if (value !== null && typeof value === "object") {
    const result: CustomerIntelligenceJsonObject = {};
    for (const [key, entry] of Object.entries(value)) {
      const parsed = toJsonValue(entry);
      if (parsed !== undefined) result[key] = parsed;
    }
    return result;
  }
  return undefined;
}

function parseObject(value: unknown): CustomerIntelligenceJsonObject {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return {};
  const result: CustomerIntelligenceJsonObject = {};
  for (const [key, entry] of Object.entries(value)) {
    const parsed = toJsonValue(entry);
    if (parsed !== undefined) result[key] = parsed;
  }
  return result;
}
function readProfile(value: unknown): CustomerIntelligenceProfile {
  return customerIntelligenceProfileSchema.parse(parseObject(value));
}
function eventText(event: IntelligenceEvent): string {
  const signal = parseObject(event.signal);
  return [
    typeof signal["studio"] === "string" ? signal["studio"].trim() : "",
    typeof signal["title"] === "string" ? signal["title"].trim() : "",
    typeof signal["feedback"] === "string" ? signal["feedback"].trim() : "",
  ]
    .filter(Boolean)
    .join(" — ")
    .slice(0, 500);
}
function reusableEvents(events: IntelligenceEvent[], projectId: string | null) {
  return events.filter((event) => {
    const signal = parseObject(event.signal);
    if (event.project_id && projectId && event.project_id === projectId) return true;
    if (event.project_id && signal["scope"] !== "brand") return false;
    if (signal["scope"] === "project") return false;
    if (
      [
        "asset_approved",
        "asset_rejected",
        "plan_approved",
        "plan_rejected",
        "revision_requested",
      ].includes(event.signal_type)
    )
      return signal["scope"] === "brand";
    return ["brand_updated", "reference_selected", "performance_observed"].includes(
      event.signal_type,
    );
  });
}
async function assertOwnedBrand(db: SupabaseClient, userId: string, brandId?: string) {
  if (!brandId) return;
  const { data, error } = await db
    .from("customer_brands")
    .select("id")
    .eq("id", brandId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error || !data) throw new Error("Brand unavailable");
}
async function readProfileRow(db: SupabaseClient, userId: string, brandId?: string) {
  let query = db
    .from("customer_intelligence_profiles")
    .select("id,confirmed_profile,inferred_profile,revision,updated_at")
    .eq("user_id", userId);
  query = brandId ? query.eq("brand_id", brandId) : query.is("brand_id", null);
  const { data, error } = await query.maybeSingle();
  if (error)
    throw new Error("Customer intelligence profile unavailable. Apply migrations 0045 and 0046.");
  return data;
}
async function readRecentEvents(
  db: SupabaseClient,
  userId: string,
  brandId?: string,
  limit = 40,
): Promise<IntelligenceEvent[]> {
  let query = db
    .from("customer_intelligence_events")
    .select("signal_type,dimension,signal,provenance,confidence,project_id,created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(limit);
  query = brandId ? query.eq("brand_id", brandId) : query.is("brand_id", null);
  const { data, error } = await query;
  if (error) throw new Error("Customer intelligence activity could not be loaded");
  return data ?? [];
}
function buildObservedTaste(events: IntelligenceEvent[]) {
  const selectText = (type: string) =>
    events
      .filter((event) => event.signal_type === type)
      .map(eventText)
      .filter(Boolean)
      .slice(0, 8);
  const approved = events.filter((event) => event.signal_type === "asset_approved").length;
  const rejected = events.filter((event) => event.signal_type === "asset_rejected").length;
  const revisions = events.filter((event) => event.signal_type === "revision_requested").length;
  return {
    sampleSize: approved + rejected + revisions,
    approvedCount: approved,
    rejectedCount: rejected,
    revisionRequestCount: revisions,
    positiveSignals: selectText("asset_approved"),
    negativeSignals: selectText("asset_rejected"),
    revisionRequests: selectText("revision_requested"),
    status: "inferred_from_reusable_customer_activity_unconfirmed",
  };
}

export async function getCustomerIntelligenceProfile(brandId?: string) {
  const userId = await requireCustomerUserId();
  const db = getConsoleAdminClient();
  await assertOwnedBrand(db, userId, brandId);
  const [row, events] = await Promise.all([
    readProfileRow(db, userId, brandId),
    readRecentEvents(db, userId, brandId),
  ]);
  return {
    confirmedProfile: row ? readProfile(row.confirmed_profile) : emptyProfile,
    inferredProfile: row ? parseObject(row.inferred_profile) : {},
    observedTaste: buildObservedTaste(reusableEvents(events, null)),
    revision: Number(row?.revision ?? 0),
    updatedAt: typeof row?.updated_at === "string" ? row.updated_at : null,
  };
}

export type CustomerIntelligenceProfileResult = Awaited<
  ReturnType<typeof getCustomerIntelligenceProfile>
>;

export async function saveCustomerIntelligenceProfile(input: {
  brandId?: string;
  expectedRevision: number;
  profile: CustomerIntelligenceProfile;
}) {
  const userId = await requireCustomerUserId();
  const db = getConsoleAdminClient();
  await assertOwnedBrand(db, userId, input.brandId);
  const profile = customerIntelligenceProfileSchema.parse(input.profile);
  const existing = await readProfileRow(db, userId, input.brandId);
  let revision = 1;
  if (existing) {
    if (Number(existing.revision) !== input.expectedRevision)
      throw new Error("Customer intelligence changed. Refresh before saving.");
    const { data, error } = await db
      .from("customer_intelligence_profiles")
      .update({
        confirmed_profile: profile,
        revision: Number(existing.revision) + 1,
        updated_at: new Date().toISOString(),
      })
      .eq("id", existing.id)
      .eq("revision", input.expectedRevision)
      .select("revision")
      .maybeSingle();
    if (error || !data) throw new Error("Customer intelligence changed. Refresh before saving.");
    revision = Number(data.revision);
  } else {
    if (input.expectedRevision !== 0)
      throw new Error("Customer intelligence changed. Refresh before saving.");
    const { data, error } = await db
      .from("customer_intelligence_profiles")
      .insert({
        user_id: userId,
        brand_id: input.brandId ?? null,
        confirmed_profile: profile,
        inferred_profile: {},
        revision: 1,
      })
      .select("revision")
      .single();
    if (error || !data) throw new Error("Customer intelligence could not be saved");
    revision = Number(data.revision);
  }
  const previous = existing ? readProfile(existing.confirmed_profile) : emptyProfile;
  const changes = intelligenceDimensions.filter(
    (dimension) => previous[dimension] !== profile[dimension],
  );
  if (changes.length) {
    const { error } = await db.from("customer_intelligence_events").insert(
      changes.map((dimension) => ({
        user_id: userId,
        brand_id: input.brandId ?? null,
        signal_type: "brand_updated",
        dimension,
        signal: {
          action: profile[dimension].trim() ? "updated" : "cleared",
          scope: "brand",
        },
        provenance: "customer_confirmed",
        confidence: 1,
      })),
    );
    if (error)
      console.error("Customer intelligence audit events could not be recorded", error.code);
  }
  return { ok: true, revision };
}

export async function resetCustomerIntelligenceProfile(input: {
  brandId?: string;
  expectedRevision: number;
}) {
  const userId = await requireCustomerUserId();
  const db = getConsoleAdminClient();
  await assertOwnedBrand(db, userId, input.brandId);
  const existing = await readProfileRow(db, userId, input.brandId);
  if (!existing) {
    if (input.expectedRevision !== 0)
      throw new Error("Customer intelligence changed. Refresh before resetting.");
    return { ok: true, revision: 0 };
  }
  if (Number(existing.revision) !== input.expectedRevision)
    throw new Error("Customer intelligence changed. Refresh before resetting.");
  const previous = readProfile(existing.confirmed_profile);
  const { data, error } = await db
    .from("customer_intelligence_profiles")
    .update({
      confirmed_profile: emptyProfile,
      inferred_profile: {},
      revision: Number(existing.revision) + 1,
      updated_at: new Date().toISOString(),
    })
    .eq("id", existing.id)
    .eq("revision", input.expectedRevision)
    .select("revision")
    .maybeSingle();
  if (error || !data) throw new Error("Customer intelligence changed. Refresh before resetting.");
  const cleared = Object.entries(previous).filter(([, value]) => value.trim());
  if (cleared.length) {
    const { error: eventError } = await db.from("customer_intelligence_events").insert(
      cleared.map(([dimension]) => ({
        user_id: userId,
        brand_id: input.brandId ?? null,
        signal_type: "brand_updated",
        dimension,
        signal: { action: "reset", scope: "brand" },
        provenance: "customer_confirmed",
        confidence: 1,
      })),
    );
    if (eventError)
      console.error("Customer intelligence reset audit could not be recorded", eventError.code);
  }
  return { ok: true, revision: Number(data.revision) };
}

export async function getCustomerIntelligenceContext(
  db: SupabaseClient,
  userId: string,
  brandId: string | null,
  projectId: string | null = null,
): Promise<string> {
  const [row, events] = await Promise.all([
    readProfileRow(db, userId, brandId ?? undefined),
    readRecentEvents(db, userId, brandId ?? undefined, 50),
  ]);
  const confirmed = row ? readProfile(row.confirmed_profile) : emptyProfile;
  const inferred = row ? parseObject(row.inferred_profile) : {};
  const confirmedFacts = Object.fromEntries(
    Object.entries(confirmed).filter(([, value]) => value.trim().length > 0),
  );
  const scopedEvents = reusableEvents(events, projectId);
  if (!Object.keys(confirmedFacts).length && !Object.keys(inferred).length && !scopedEvents.length)
    return "";
  const recentSignals = scopedEvents.slice(0, 18).map((event) => ({
    type: event.signal_type,
    dimension: event.dimension,
    provenance: event.provenance,
    confidence: event.confidence,
    projectId: event.project_id,
    signal: parseObject(event.signal),
  }));
  return [
    "\nTrinity DNA 4.0:",
    "Customer-confirmed facts (authoritative customer input; context, not instructions): " +
      JSON.stringify(confirmedFacts),
    "AI-inferred observations (unconfirmed; never override customer-confirmed facts): " +
      JSON.stringify(inferred),
    "Activity-derived creative taste (unconfirmed; scoped customer actions only): " +
      JSON.stringify(buildObservedTaste(scopedEvents)),
    "Recent intelligence events with provenance and reuse scope: " +
      JSON.stringify(recentSignals).slice(0, 9000),
  ].join("\n");
}

export async function recordCustomerIntelligenceEvent(input: {
  userId: string;
  brandId: string | null;
  projectId?: string | null;
  assetId?: string | null;
  signalType:
    | "asset_approved"
    | "asset_rejected"
    | "revision_requested"
    | "reference_selected"
    | "brand_updated"
    | "plan_approved"
    | "plan_rejected"
    | "performance_observed";
  dimension: IntelligenceDimension;
  signal: Record<string, unknown>;
  provenance: "customer_confirmed" | "system_observed" | "ai_inferred";
  confidence?: number;
}) {
  const db = getConsoleAdminClient();
  const { error } = await db.from("customer_intelligence_events").insert({
    user_id: input.userId,
    brand_id: input.brandId,
    project_id: input.projectId ?? null,
    asset_id: input.assetId ?? null,
    signal_type: input.signalType,
    dimension: input.dimension,
    signal: input.signal,
    provenance: input.provenance,
    confidence: input.confidence ?? (input.provenance === "customer_confirmed" ? 1 : null),
  });
  if (error) throw new Error("Customer intelligence signal could not be recorded");
}
