import { getRequest } from "@tanstack/react-start/server";
import { getConsoleAdminClient, isMissingTableError } from "@/services/supabase-console.server";
import { checkRateLimitEdge } from "@/lib/rate-limit.server";
import { moveProject } from "@/domain/transitions";

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function getPortalProjectByToken(rawToken: string): Promise<{
  found: boolean;
  expired?: boolean;
  project?: {
    id: string;
    offerCode: string;
    status: string;
    revisionRoundsIncluded: number;
    revisionRoundsUsed: number;
    dueOn: string | null;
    clientName: string;
    showWowUpgradeCredit: boolean;
    deliverables: Array<{
      id: string;
      title: string;
      version: number;
      status: string;
      signedUrl: string | null;
    }>;
  };
}> {
  const db = getConsoleAdminClient();
  const req = getRequest();
  const ip = req?.headers.get("x-forwarded-for") ?? "unknown";
  const rl = await checkRateLimitEdge(db, `portal:${ip}`, 10);
  if (!rl.allowed) {
    throw new Error("Too many portal lookup attempts. Please wait a minute.");
  }
  const tokenHash = await sha256Hex(rawToken.trim());

  const { data: project, error } = await db
    .from("projects")
    .select("*, clients(name)")
    .eq("portal_token_hash", tokenHash)
    .maybeSingle();

  if (error) {
    if (isMissingTableError(error)) return { found: false };
    throw new Error(error.message);
  }
  if (!project) return { found: false };

  if (
    project.portal_token_expires_at &&
    new Date(String(project.portal_token_expires_at)).getTime() < Date.now()
  ) {
    return { found: true, expired: true };
  }

  const { data: deliverables } = await db
    .from("deliverables")
    .select("*")
    .eq("project_id", String(project.id))
    .order("created_at", { ascending: false });

  const enrichedDeliverables = await Promise.all(
    (deliverables ?? []).map(async (d) => {
      const path = typeof d.storage_path === "string" ? d.storage_path : "";
      let signedUrl: string | null = null;
      if (path) {
        const { data: signed } = await db.storage
          .from("deliverables")
          .createSignedUrl(path, 3600);
        signedUrl = signed?.signedUrl ?? null;
      }
      return {
        id: String(d.id),
        title: String(d.title),
        version: Number(d.version),
        status: String(d.status),
        signedUrl,
      };
    }),
  );

  const clientName =
    typeof project.clients === "object" &&
    project.clients !== null &&
    "name" in project.clients
      ? String(project.clients.name)
      : "Client";

  const offerCode = String(project.offer_code);
  const createdMs = new Date(String(project.created_at)).getTime();
  const within14Days = Date.now() - createdMs <= 14 * 24 * 60 * 60 * 1000;
  const showWowUpgradeCredit =
    (offerCode === "wow_reel" || offerCode === "wow_reel_founding") && within14Days;

  return {
    found: true,
    expired: false,
    project: {
      id: String(project.id),
      offerCode,
      status: String(project.status),
      revisionRoundsIncluded: Number(project.revision_rounds_included),
      revisionRoundsUsed: Number(project.revision_rounds_used),
      dueOn: project.due_on ? String(project.due_on) : null,
      clientName,
      showWowUpgradeCredit,
      deliverables: enrichedDeliverables,
    },
  };
}

export async function approvePortalDeliverable(
  rawToken: string,
  deliverableId: string,
): Promise<{ ok: boolean }> {
  const lookup = await getPortalProjectByToken(rawToken);
  if (!lookup.found || lookup.expired || !lookup.project) {
    throw new Error("Invalid or expired portal link");
  }
  const db = getConsoleAdminClient();

  await db
    .from("deliverables")
    .update({ status: "approved" })
    .eq("id", deliverableId)
    .eq("project_id", lookup.project.id);

  if (lookup.project.status === "in_review") {
    const next = moveProject("in_review", "delivered");
    await db.from("projects").update({ status: next }).eq("id", lookup.project.id);
  }

  return { ok: true };
}

export async function submitPortalRevisionRequest(input: {
  token: string;
  deliverableId?: string | undefined;
  notes: string;
}): Promise<{ round: number; billable: boolean }> {
  const lookup = await getPortalProjectByToken(input.token);
  if (!lookup.found || lookup.expired || !lookup.project) {
    throw new Error("Invalid or expired portal link");
  }
  const db = getConsoleAdminClient();

  const { data: proj } = await db
    .from("projects")
    .select("workspace_id")
    .eq("id", lookup.project.id)
    .single();
  if (!proj) throw new Error("Project not found");

  if (input.deliverableId) {
    await db
      .from("deliverables")
      .update({ status: "changes_requested" })
      .eq("id", input.deliverableId)
      .eq("project_id", lookup.project.id);
  }

  const { data: rev, error } = await db
    .from("revision_requests")
    .insert({
      workspace_id: String(proj.workspace_id),
      project_id: lookup.project.id,
      deliverable_id: input.deliverableId || null,
      notes: input.notes,
    })
    .select("round, billable")
    .single();

  if (error || !rev) throw new Error(error?.message ?? "Could not submit revision");

  return {
    round: Number(rev.round),
    billable: Boolean(rev.billable),
  };
}
