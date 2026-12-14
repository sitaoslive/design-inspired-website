import { getConsoleAdminClient } from "@/services/supabase-console.server";
import { requireCustomerUserId } from "./customer-auth.server";
import { requirePlatformOwner } from "./admin-settings.server";
import {
  customerServiceKeys,
  type CustomerServiceKey,
  type ContractedServiceGrant,
} from "@/domain/customer-service-entitlements";

type EntitlementDb = ReturnType<typeof getConsoleAdminClient>;
type ServiceUsageReservation = { tracked: boolean; idempotencyKey: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

type ServiceEntitlementSummaryRow = {
  id: string;
  service_key: string;
  allowance_units: number;
  used_units: number;
  remaining_units: number;
  period_unit: string;
  expires_at: string | null;
  reason: string;
};

async function readEntitlements(
  db: EntitlementDb,
  userId: string,
): Promise<ContractedServiceGrant[]> {
  const { error: reconcileError } = await db.rpc("reconcile_customer_service_usage", {
    p_user: userId,
  });
  if (reconcileError)
    throw new Error("Customer service usage reconciliation unavailable. Apply migration 0046.");
  const { data, error } = await db.rpc("customer_service_entitlement_summary", {
    p_user: userId,
  });
  if (error) throw new Error("Customer service entitlements unavailable. Apply migration 0046.");
  return (data ?? []).map((row: ServiceEntitlementSummaryRow) => ({
    id: String(row.id),
    serviceKey: String(row.service_key),
    allowanceUnits: Number(row.allowance_units),
    usedUnits: Number(row.used_units),
    remainingUnits: Number(row.remaining_units),
    periodUnit: row.period_unit === "lifetime" ? "lifetime" : "monthly",
    expiresAt: typeof row.expires_at === "string" ? row.expires_at : null,
    reason: String(row.reason),
  }));
}

export async function listCustomerServiceEntitlementsForUser(db: EntitlementDb, userId: string) {
  return readEntitlements(db, userId);
}

export async function listCustomerServiceEntitlements() {
  const userId = await requireCustomerUserId();
  return readEntitlements(getConsoleAdminClient(), userId);
}

export async function listAdminCustomerServiceEntitlements(userId: string) {
  const ctx = await requirePlatformOwner();
  return readEntitlements(ctx.db, userId);
}

export async function saveCustomerServiceEntitlement(input: {
  userId: string;
  serviceKey: CustomerServiceKey;
  allowanceUnits: number;
  periodUnit: "monthly" | "lifetime";
  days: number;
  reason: string;
  revoke: boolean;
}) {
  const ctx = await requirePlatformOwner();
  if (input.userId === ctx.userId)
    throw new Error("The platform owner cannot grant themselves customer service access");
  if (!customerServiceKeys.includes(input.serviceKey)) throw new Error("Unknown service key");
  if (
    !Number.isInteger(input.allowanceUnits) ||
    input.allowanceUnits < 1 ||
    input.allowanceUnits > 100000 ||
    !Number.isInteger(input.days) ||
    input.days < 1 ||
    input.days > 3650 ||
    !input.reason.trim() ||
    input.reason.length > 500
  )
    throw new Error("Invalid service entitlement details");

  const { data: user, error: userError } = await ctx.db.auth.admin.getUserById(input.userId);
  if (userError || !user.user) throw new Error("Customer account not found");

  if (input.revoke) {
    const { error } = await ctx.db
      .from("customer_service_entitlements")
      .update({ status: "revoked", updated_at: new Date().toISOString() })
      .eq("user_id", input.userId)
      .eq("service_key", input.serviceKey)
      .eq("source_key", "manual")
      .eq("status", "active");
    if (error) throw new Error("Service entitlement could not be revoked");
  } else {
    const { error } = await ctx.db.from("customer_service_entitlements").upsert(
      {
        user_id: input.userId,
        service_key: input.serviceKey,
        allowance_units: input.allowanceUnits,
        period_unit: input.periodUnit,
        source_key: "manual",
        reason: input.reason.trim(),
        status: "active",
        expires_at: new Date(Date.now() + input.days * 86400000).toISOString(),
        created_by: ctx.userId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,service_key,source_key" },
    );
    if (error) throw new Error("Service entitlement could not be saved");
  }
  return { ok: true };
}

export async function reserveStudioServiceUsage(
  db: EntitlementDb,
  userId: string,
  serviceKey: CustomerServiceKey,
  jobId: string,
  projectId: string | null,
): Promise<ServiceUsageReservation> {
  const idempotencyKey = "studio-job:" + jobId;
  const { data, error } = await db.rpc("reserve_customer_service_usage", {
    p_user: userId,
    p_service: serviceKey,
    p_units: 1,
    p_idempotency: idempotencyKey,
    p_project: projectId,
    p_job: jobId,
  });
  if (error) throw new Error("Unable to verify the contracted service allowance");
  const result = isRecord(data) ? data : {};
  if (result["allowed"] !== true || result["tracked"] !== true)
    throw new Error(
      "Your contracted studio allowance is no longer available. Refresh your workspace.",
    );
  return { tracked: true, idempotencyKey };
}

export async function confirmStudioServiceUsage(
  db: EntitlementDb,
  userId: string,
  reservation: ServiceUsageReservation,
) {
  if (!reservation.tracked) return;
  const { data, error } = await db.rpc("confirm_customer_service_usage", {
    p_user: userId,
    p_idempotency: reservation.idempotencyKey,
  });
  if (error || data !== true)
    console.error(
      "Studio service usage confirmation requires reconciliation",
      reservation.idempotencyKey,
    );
}

export async function releaseStudioServiceUsage(
  db: EntitlementDb,
  userId: string,
  reservation: ServiceUsageReservation,
) {
  if (!reservation.tracked) return;
  const { data, error } = await db.rpc("release_customer_service_usage", {
    p_user: userId,
    p_idempotency: reservation.idempotencyKey,
  });
  if (error || data !== true)
    console.error(
      "Studio service usage release requires reconciliation",
      reservation.idempotencyKey,
    );
}
