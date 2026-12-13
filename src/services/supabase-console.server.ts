import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getRequest } from "@tanstack/react-start/server";

let _adminClient: SupabaseClient | undefined;

export function getConsoleAdminClient(): SupabaseClient {
  if (_adminClient) return _adminClient;

  const url = process.env["SUPABASE_URL"];
  const serviceKey = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!url || !serviceKey) {
    throw new Error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  }

  _adminClient = createClient(url, serviceKey, {
    auth: {
      storage: undefined,
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  return _adminClient;
}

export interface AuthenticatedWorkspaceContext {
  userId: string;
  workspaceId: string;
  role: "owner" | "editor";
  db: SupabaseClient;
}

export function isMissingTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    Boolean(error.message && error.message.includes("does not exist"))
  );
}

export async function requireWorkspaceMember(): Promise<AuthenticatedWorkspaceContext> {
  const request = getRequest();
  const authHeader = request?.headers.get("authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    throw new Error("Unauthorized: missing Bearer token");
  }
  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) {
    throw new Error("Unauthorized: empty Bearer token");
  }

  const db = getConsoleAdminClient();
  const { data: userData, error: userErr } = await db.auth.getUser(token);
  if (userErr || !userData.user) {
    throw new Error("Unauthorized: invalid session");
  }

  if (process.env["ENFORCE_OWNER_MFA"] === "true") {
    const factors = userData.user.factors ?? [];
    const hasVerifiedMfa = factors.some((f) => f.status === "verified");
    if (!hasVerifiedMfa) {
      throw new Error("MFA required: please enroll TOTP or passkey for owner console access");
    }
  }

  const { data: member, error: memberErr } = await db
    .from("workspace_members")
    .select("workspace_id, role")
    .eq("user_id", userData.user.id)
    .limit(1)
    .maybeSingle();

  if (memberErr) {
    if (isMissingTableError(memberErr)) {
      throw new Error(
        "Console tables not yet applied. Run docs/sql/0001_core.sql and 0002_guardrails.sql in Supabase.",
      );
    }
    throw new Error("Could not verify workspace membership");
  }

  if (!member || (member.role !== "owner" && member.role !== "editor")) {
    throw new Error("Forbidden: owner or editor workspace membership required");
  }

  return {
    userId: userData.user.id,
    workspaceId: String(member.workspace_id),
    role: member.role,
    db,
  };
}

export async function appendConsoleEvent(
  db: SupabaseClient,
  params: {
    workspaceId: string;
    actor: string;
    entity: string;
    entityId?: string | null;
    type: string;
    payload?: Record<string, unknown>;
  },
): Promise<void> {
  const { error } = await db.from("events").insert({
    workspace_id: params.workspaceId,
    actor: params.actor,
    entity: params.entity,
    entity_id: params.entityId ?? null,
    type: params.type,
    payload: params.payload ?? {},
  });
  if (error) {
    console.error("Failed to append event", error.message);
  }
}

export async function claimWebhookReceipt(
  db: SupabaseClient,
  provider: "stripe" | "ghl" | "n8n",
  eventId: string,
): Promise<boolean> {
  const { error } = await db
    .from("webhook_receipts")
    .insert({ provider, event_id: eventId });
  if (!error) return true;
  if (error.code === "23505") return false;
  throw new Error(`webhook_receipts_claim_failed: ${error.message}`);
}

export async function releaseWebhookReceipt(
  db: SupabaseClient,
  provider: "stripe" | "ghl" | "n8n",
  eventId: string,
): Promise<void> {
  await db
    .from("webhook_receipts")
    .delete()
    .eq("provider", provider)
    .eq("event_id", eventId);
}
