import { getConsoleAdminClient } from "@/services/supabase-console.server";
import { requireCustomerUserId } from "./customer-auth.server";
import { recordCustomerIntelligenceEvent } from "./customer-intelligence.server";
import { buildDiscovery } from "@/domain/adaptive-onboarding";
import type { BrandDnaRow } from "./studios.server";
export interface CustomerBrand extends BrandDnaRow {
  id: string;
  industry: string;
}
export async function requireBrandCustomer() {
  const db = getConsoleAdminClient();
  const userId = await requireCustomerUserId();
  return { db, userId };
}
function readString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}
export function mapCustomerBrand(row: Record<string, unknown>): CustomerBrand {
  const id = readString(row["id"]);
  const brandName = readString(row["brand_name"]);
  if (!id || !brandName) throw new Error("Invalid saved brand profile");
  const industry = readString(row["industry"], "other") || "other";
  const raw = row["discovery"];
  const answers =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? Object.fromEntries(
          Object.entries(raw).filter(
            (entry): entry is [string, string] => typeof entry[1] === "string",
          ),
        )
      : {};
  return {
    id,
    brand_name: brandName,
    audience: readString(row["audience"]),
    tone: readString(row["tone"]),
    colors: readString(row["colors"]),
    visual_style: readString(row["visual_style"]),
    references_notes: readString(row["references_notes"]),
    industry,
    discovery: { industry, answers },
  };
}
export async function listCustomerBrands() {
  const { db, userId } = await requireBrandCustomer();
  const { data, error } = await db
    .from("customer_brands")
    .select("*")
    .eq("user_id", userId)
    .order("created_at")
    .limit(100);
  if (error) throw new Error("Brand library unavailable. Check migration 0014.");
  return (data ?? []).map(mapCustomerBrand);
}
export async function saveCustomerBrand(
  input: Omit<CustomerBrand, "id" | "discovery"> & {
    id?: string | undefined;
    answers: Record<string, string>;
  },
) {
  const { db, userId } = await requireBrandCustomer();
  const discovery = buildDiscovery(input.industry, {
    ...input.answers,
    business_name: input.brand_name,
    audience: input.audience,
    tone: input.tone,
  });
  const row = {
    brand_name: input.brand_name,
    audience: input.audience,
    tone: input.tone,
    colors: input.colors,
    visual_style: input.visual_style,
    references_notes: input.references_notes,
    industry: input.industry,
    discovery: discovery.confirmed,
    updated_at: new Date().toISOString(),
  };
  const query = input.id
    ? db.from("customer_brands").update(row).eq("id", input.id).eq("user_id", userId)
    : db.from("customer_brands").insert({ ...row, user_id: userId });
  const { data, error } = await query.select("*").single();
  if (error || !data) throw new Error("Brand could not be saved");
  try {
    await Promise.all([
      recordCustomerIntelligenceEvent({
        userId,
        brandId: String(data.id),
        signalType: "brand_updated",
        dimension: "brand",
        signal: {
          action: input.id ? "brand_updated" : "brand_created",
          brandName: input.brand_name,
          scope: "brand",
        },
        provenance: "customer_confirmed",
        confidence: 1,
      }),
      recordCustomerIntelligenceEvent({
        userId,
        brandId: String(data.id),
        signalType: "brand_updated",
        dimension: "business",
        signal: { action: "discovery_confirmed", industry: input.industry, scope: "brand" },
        provenance: "customer_confirmed",
        confidence: 1,
      }),
    ]);
  } catch (signalError) {
    console.error("Customer brand intelligence signals could not be recorded", signalError);
  }
  return mapCustomerBrand(data);
}
export async function linkCustomerProjectBrand(input: { projectId: string; brandId: string }) {
  const { db, userId } = await requireBrandCustomer();
  const { data: brand, error: brandError } = await db
    .from("customer_brands")
    .select("brand_name")
    .eq("id", input.brandId)
    .eq("user_id", userId)
    .single();
  if (brandError || !brand) throw new Error("Brand unavailable");
  // Do not move existing creative history to a different brand.
  const { data: project, error: projectError } = await db
    .from("customer_projects")
    .select("brand_id,brand_name")
    .eq("id", input.projectId)
    .eq("user_id", userId)
    .single();
  if (projectError || !project) throw new Error("Project unavailable");
  if (project.brand_id && project.brand_id !== input.brandId)
    throw new Error("Create a new project for a different brand");
  if (
    String(project.brand_name).trim().toLowerCase() !==
    String(brand.brand_name).trim().toLowerCase()
  )
    throw new Error("Only link an existing project to its matching brand");
  const { data, error } = await db
    .from("customer_projects")
    .update({ brand_id: input.brandId, updated_at: new Date().toISOString() })
    .eq("id", input.projectId)
    .eq("user_id", userId)
    .is("brand_id", null)
    .select("id")
    .maybeSingle();
  if (error || (!data && project.brand_id !== input.brandId))
    throw new Error("Project could not be linked");
  return { ok: true };
}
