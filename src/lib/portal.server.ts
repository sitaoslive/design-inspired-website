import { serviceScopeSnapshotSchema } from "@/domain/proposal";
import { getRequest } from "@tanstack/react-start/server";
import {
  getConsoleAdminClient,
  isMissingTableError,
  requireWorkspaceMember,
} from "@/services/supabase-console.server";
import { checkRateLimitEdge } from "@/lib/rate-limit.server";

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
    onboarding: Awaited<ReturnType<typeof readProjectIntake>>;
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
  const ip = req?.headers.get("cf-connecting-ip")?.slice(0, 64) ?? "unknown";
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
    !project.portal_token_expires_at ||
    new Date(String(project.portal_token_expires_at)).getTime() <= Date.now()
  ) {
    return { found: true, expired: true };
  }

  const onboarding = await readProjectIntake(db, {
    id: String(project.id),
    workspace_id: String(project.workspace_id),
    deal_id: project.deal_id ? String(project.deal_id) : null,
    offer_code: String(project.offer_code),
  });
  const { data: deliverables, error: deliverableError } = await db
    .from("deliverables")
    .select("*")
    .eq("project_id", String(project.id))
    .eq("workspace_id", String(project.workspace_id))
    .neq("status", "draft")
    .order("created_at", { ascending: false });
  if (deliverableError) throw new Error("Could not load deliverables");

  const enrichedDeliverables = await Promise.all(
    (deliverables ?? []).map(async (d) => {
      const path = typeof d.storage_path === "string" ? d.storage_path : "";
      let signedUrl: string | null = null;
      if (path.startsWith(String(project.workspace_id) + "/")) {
        const { data: signed } = await db.storage.from("deliverables").createSignedUrl(path, 300);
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
    typeof project.clients === "object" && project.clients !== null && "name" in project.clients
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
      onboarding,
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

  const { data, error } = await db.rpc("approve_portal_asset", {
    p_hash: await sha256Hex(rawToken.trim()),
    p_asset: deliverableId,
  });
  if (error || data !== true)
    throw new Error("Deliverable unavailable or no longer eligible for approval");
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

  const { data, error } = await db.rpc("request_portal_revision", {
    p_hash: await sha256Hex(input.token.trim()),
    p_asset: input.deliverableId ?? null,
    p_notes: input.notes,
  });
  if (error || !data)
    throw new Error("Revision could not be saved. Check the latest deliverable and try again.");
  return { round: Number(data.round), billable: Boolean(data.billable) };
}

async function readProjectIntake(
  db: ReturnType<typeof getConsoleAdminClient>,
  project: { id: string; workspace_id: string; deal_id: string | null; offer_code: string },
) {
  const [intake, deal] = await Promise.all([
    db
      .from("project_intakes")
      .select("brief,answers,version,submitted_at,reviewed_at")
      .eq("project_id", project.id)
      .maybeSingle(),
    project.deal_id
      ? db
          .from("deals")
          .select("service_scope_snapshot")
          .eq("id", project.deal_id)
          .eq("workspace_id", project.workspace_id)
          .eq("offer_code", project.offer_code)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (intake.error || deal.error)
    throw new Error("Project onboarding unavailable. Check migration 0017.");
  const scope =
    deal.data?.service_scope_snapshot == null
      ? null
      : serviceScopeSnapshotSchema.parse(deal.data.service_scope_snapshot);
  const saved = intake.data;
  return {
    offerName: scope?.offerName ?? project.offer_code,
    description: scope?.description ?? "",
    deliverables: scope?.deliverables ?? [],
    requirements: scope?.intakeRequirements ?? [],
    hasSavedScope: !!scope,
    brief: String(saved?.brief ?? ""),
    answers: (Array.isArray(saved?.answers) ? saved.answers : []).map(String),
    version: Number(saved?.version ?? 0),
    submittedAt: saved?.submitted_at ? String(saved.submitted_at) : null,
    reviewedAt: saved?.reviewed_at ? String(saved.reviewed_at) : null,
  };
}
export async function submitProjectIntake(input: {
  token: string;
  brief: string;
  answers: string[];
  expectedVersion: number;
}) {
  const db = getConsoleAdminClient();
  const hash = await sha256Hex(input.token.trim());
  if (!(await checkRateLimitEdge(db, "intake:" + hash, 6)).allowed)
    throw new Error("Onboarding temporarily limited. Try again shortly.");
  const { data, error } = await db.rpc("submit_project_intake", {
    p_hash: hash,
    p_brief: input.brief,
    p_answers: input.answers,
    p_expected_version: input.expectedVersion,
  });
  if (error || !data)
    throw new Error(
      error?.message.includes("intake_changed")
        ? "This brief changed. Refresh before saving again."
        : "Could not save onboarding. Check the link and complete all required fields.",
    );
  return { version: Number(data) };
}
export async function getOwnerProjectIntake(projectId: string) {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner access required");
  const { data, error } = await ctx.db
    .from("projects")
    .select("id,workspace_id,deal_id,offer_code,status")
    .eq("id", projectId)
    .eq("workspace_id", ctx.workspaceId)
    .single();
  if (error || !data) throw new Error("Project unavailable");
  return {
    status: String(data.status),
    ...(await readProjectIntake(ctx.db, {
      id: String(data.id),
      workspace_id: String(data.workspace_id),
      deal_id: data.deal_id ? String(data.deal_id) : null,
      offer_code: String(data.offer_code),
    })),
  };
}
export async function acceptProjectIntake(projectId: string, version: number) {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner access required");
  const { data, error } = await ctx.db.rpc("accept_project_intake", {
    p_workspace: ctx.workspaceId,
    p_actor: ctx.userId,
    p_project: projectId,
    p_version: version,
  });
  if (error || data !== true)
    throw new Error("Brief changed or is no longer awaiting review. Refresh the project.");
  return { ok: true };
}
export async function revokeProjectPortal(projectId: string) {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner access required");
  const { data, error } = await ctx.db
    .from("projects")
    .update({ portal_token_hash: null, portal_token_expires_at: null })
    .eq("id", projectId)
    .eq("workspace_id", ctx.workspaceId)
    .select("id")
    .maybeSingle();
  if (error || !data) throw new Error("Portal link could not be revoked");
  return { ok: true };
}
