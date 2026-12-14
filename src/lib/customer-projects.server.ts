import { getRequest } from "@tanstack/react-start/server";
import { getConsoleAdminClient, isMissingTableError } from "@/services/supabase-console.server";
import { studios } from "@/lib/site-content";

export type StudioStageStatus = "not_started" | "in_progress" | "completed";

export interface CustomerPlanJson {
  concept?: string | undefined;
  phases?: Array<{ name: string; deliverables: string[] }> | undefined;
  nextStep?: string | undefined;
}

export interface CustomerProjectRow {
  id: string;
  user_id: string;
  title: string;
  brand_name: string;
  brand_id: string | null;
  best_fit_studio: string;
  goals: string;
  plan_json: CustomerPlanJson;
  studio_progress: Record<string, StudioStageStatus>;
  created_at: string;
  updated_at: string;
}

async function requireCustomerUserId(): Promise<string> {
  const request = getRequest();
  const authHeader = request?.headers.get("authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    throw new Error("Please sign in first");
  }
  const token = authHeader.slice("Bearer ".length).trim();
  const db = getConsoleAdminClient();
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) {
    throw new Error("Invalid session");
  }
  return data.user.id;
}

function defaultStudioProgress(
  recommended?: readonly string[],
): Record<string, StudioStageStatus> {
  const out: Record<string, StudioStageStatus> = {};
  const list = recommended && recommended.length > 0 ? recommended : studios.map((s) => s.name);
  for (const name of list) {
    out[name] = "not_started";
  }
  return out;
}

function parseStudioProgress(raw: unknown): Record<string, StudioStageStatus> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return {};
  }
  const out: Record<string, StudioStageStatus> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v === "not_started" || v === "in_progress" || v === "completed") {
      out[k] = v;
    }
  }
  return out;
}

function parsePlanJson(raw: unknown): CustomerPlanJson {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  const rec = Object.fromEntries(Object.entries(raw));
  const out: CustomerPlanJson = {};
  if (typeof rec["concept"] === "string") out.concept = rec["concept"];
  if (typeof rec["nextStep"] === "string") out.nextStep = rec["nextStep"];
  if (Array.isArray(rec["phases"])) {
    out.phases = rec["phases"]
      .filter((p): p is { name: string; deliverables: string[] } =>
        typeof p === "object" &&
        p !== null &&
        "name" in p &&
        typeof p.name === "string" &&
        "deliverables" in p &&
        Array.isArray(p.deliverables),
      )
      .map((p) => ({
        name: p.name,
        deliverables: p.deliverables.filter((d): d is string => typeof d === "string"),
      }));
  }
  return out;
}

export async function listCustomerProjects(): Promise<{
  projects: CustomerProjectRow[];
  setupRequired: boolean;
}> {
  const userId = await requireCustomerUserId();
  const db = getConsoleAdminClient();
  const { data, error } = await db
    .from("customer_projects")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });

  if (error) {
    if (isMissingTableError(error)) {
      return { projects: [], setupRequired: true };
    }
    throw new Error(error.message);
  }

  const projects: CustomerProjectRow[] = (data ?? []).map((row) => ({
    id: String(row.id),
    user_id: String(row.user_id),
    title: String(row.title),
    brand_name: String(row.brand_name),
    brand_id: typeof row.brand_id==="string"?row.brand_id:null,
    best_fit_studio: String(row.best_fit_studio),
    goals: String(row.goals ?? ""),
    plan_json: parsePlanJson(row.plan_json),
    studio_progress: parseStudioProgress(row.studio_progress),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  }));

  return { projects, setupRequired: false };
}

export async function createCustomerProject(input: {
  title: string;
  brandName: string;
  brandId?: string | undefined;
  bestFitStudio: string;
  goals: string;
  recommendedStudios?: readonly string[] | undefined;
  planJson?: CustomerPlanJson | undefined;
}): Promise<{ id: string }> {
  const userId = await requireCustomerUserId();
  const db = getConsoleAdminClient();
  let brandName=input.brandName;
  if(input.brandId){
    const {data:brand,error}=await db.from("customer_brands").select("brand_name").eq("id",input.brandId).eq("user_id",userId).single();
    if(error||!brand)throw new Error("Brand unavailable");
    brandName=String(brand.brand_name);
  }
  const progress = defaultStudioProgress(input.recommendedStudios);

  const { data, error } = await db
    .from("customer_projects")
    .insert({
      user_id: userId,
      title: input.title,
      brand_name: brandName,
      brand_id:input.brandId??null,
      best_fit_studio: input.bestFitStudio,
      goals: input.goals,
      plan_json: input.planJson ?? {},
      studio_progress: progress,
    })
    .select("id")
    .single();

  if (error || !data) throw new Error(error?.message ?? "Could not save project plan");
  return { id: String(data.id) };
}

export async function updateCustomerStudioProgress(input: {
  projectId: string;
  studioName: string;
  status: StudioStageStatus;
}): Promise<{ ok: boolean }> {
  const userId = await requireCustomerUserId();
  const db = getConsoleAdminClient();
  const { data: existing, error: readErr } = await db
    .from("customer_projects")
    .select("studio_progress")
    .eq("id", input.projectId)
    .eq("user_id", userId)
    .single();

  if (readErr || !existing) throw new Error("Project not found");

  const next = parseStudioProgress(existing.studio_progress);
  next[input.studioName] = input.status;

  const { error } = await db
    .from("customer_projects")
    .update({ studio_progress: next, updated_at: new Date().toISOString() })
    .eq("id", input.projectId)
    .eq("user_id", userId);

  if (error) throw new Error(error.message);
  return { ok: true };
}

export async function deleteCustomerProject(projectId: string): Promise<{ ok: boolean }> {
  const userId = await requireCustomerUserId();
  const db = getConsoleAdminClient();
  const { error } = await db
    .from("customer_projects")
    .delete()
    .eq("id", projectId)
    .eq("user_id", userId);
  if (error) throw new Error(error.message);
  return { ok: true };
}
