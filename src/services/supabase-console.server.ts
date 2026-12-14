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

export const SEVEN_DAYS_IDLE_SECONDS = 7 * 24 * 60 * 60;

interface SessionActivityRpcClient {
  rpc: (
    fn: string,
    params: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>;
}

function decodeJwtClaims(token: string): Record<string, unknown> | null {
  const payloadSegment = token.split(".")[1];
  if (!payloadSegment) return null;

  try {
    const base64 = payloadSegment.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    const claims: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (typeof claims !== "object" || claims === null || Array.isArray(claims)) return null;
    return Object.fromEntries(Object.entries(claims));
  } catch {
    return null;
  }
}

export function readJwtAssuranceLevel(token: string): string | null {
  const claims = decodeJwtClaims(token);
  if (!claims) return null;
  return typeof claims["aal"] === "string" ? claims["aal"] : null;
}

export async function readJwtSessionKey(token: string): Promise<string | null> {
  if (!token || token.split(".").length !== 3) return null;
  const claims = decodeJwtClaims(token);
  if (!claims) return null;
  const sessionId = claims["session_id"];
  if (typeof sessionId !== "string" || !sessionId.trim()) return null;
  const seed = `sid:${sessionId.trim()}`;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(seed));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function enforceSessionInactivity(
  db: SupabaseClient | SessionActivityRpcClient,
  userId: string,
  token: string,
): Promise<void> {
  if (process.env["ENFORCE_IDLE_SESSION_TIMEOUT"] === "false") return;
  const sessionKey = await readJwtSessionKey(token);
  if (!sessionKey) {
    throw new Error("Unauthorized: invalid session");
  }
  const { data, error } = await db.rpc("touch_user_session_activity", {
    p_user: userId,
    p_session_key: sessionKey,
    p_idle_seconds: SEVEN_DAYS_IDLE_SECONDS,
  });
  if (error) {
    const missingFn =
      error.code === "42883" ||
      error.code === "PGRST202" ||
      Boolean(error.message && /does not exist|Could not find the function/i.test(error.message));
    if (missingFn && process.env["ENFORCE_IDLE_SESSION_TIMEOUT"] !== "true") {
      return;
    }
    throw new Error(
      "Unable to verify session activity. Apply migrations 0044 and 0049, then retry.",
    );
  }
  if (data !== true) {
    throw new Error("Session expired due to 7 days of inactivity. Please sign in again.");
  }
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

  await enforceSessionInactivity(db, userData.user.id, token);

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

  // getUser() above verifies the token before we inspect its aal claim.
  // An enrolled factor alone is insufficient: the current owner session must be aal2.
  if (
    member.role === "owner" &&
    process.env["ENFORCE_OWNER_MFA"] === "true" &&
    readJwtAssuranceLevel(token) !== "aal2"
  ) {
    throw new Error("MFA required: complete TOTP or passkey verification for this owner session");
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
  const { error } = await db.from("webhook_receipts").insert({ provider, event_id: eventId });
  if (!error) return true;
  if (error.code === "23505") return false;
  throw new Error(`webhook_receipts_claim_failed: ${error.message}`);
}

export async function releaseWebhookReceipt(
  db: SupabaseClient,
  provider: "stripe" | "ghl" | "n8n",
  eventId: string,
): Promise<void> {
  await db.from("webhook_receipts").delete().eq("provider", provider).eq("event_id", eventId);
}
