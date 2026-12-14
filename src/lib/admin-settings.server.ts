import { serviceWorkflowSchema, type ServiceWorkflowStep } from "@/domain/service-workflow";
import { getStudioPrices } from "./studio-prices.server";
import { requireWorkspaceMember, appendConsoleEvent } from "@/services/supabase-console.server";

export async function requirePlatformOwner() {
  const ctx = await requireWorkspaceMember();
  if (
    ctx.role !== "owner" ||
    !process.env["TRINITY_PLATFORM_OWNER_USER_ID"] ||
    ctx.userId !== process.env["TRINITY_PLATFORM_OWNER_USER_ID"]
  )
    throw new Error(
      "Platform catalogue editing requires the designated platform owner. Configure TRINITY_PLATFORM_OWNER_USER_ID on the server.",
    );
  return ctx;
}
export async function getAdminSettings() {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner access required");
  const [offers, plans, workspace, studioPrices] = await Promise.all([
    ctx.db
      .from("offers")
      .select(
        "catalogue_revision,code,name,segment,price_usd_cents,estimated_internal_cost_cents,billing,delivery_business_days,revision_rounds,stripe_price_id,active,service_description,included_deliverables,intake_requirements,production_workflow",
      )
      .order("name"),
    ctx.db
      .from("plans")
      .select(
        "catalogue_revision,slug,name,monthly_price_cents,tagline,features,featured,sort_order,allowed_studios,delivery_model,allow_manual_quality_selection,stripe_monthly_price_id,monthly_credits,checkout_enabled",
      )
      .order("sort_order"),
    ctx.db
      .from("workspaces")
      .select("name,daily_demo_quota,daily_send_cap,timezone,monthly_revenue_target_cents")
      .eq("id", ctx.workspaceId)
      .single(),
    getStudioPrices(ctx.db),
  ]);
  if (offers.error || plans.error || workspace.error || !workspace.data)
    throw new Error("Could not load admin settings");
  return {
    canEditCatalogue:
      !!process.env["TRINITY_PLATFORM_OWNER_USER_ID"] &&
      ctx.userId === process.env["TRINITY_PLATFORM_OWNER_USER_ID"],
    studioPrices,
    offers: (offers.data ?? []).map((o) => ({
      revision: Number(o.catalogue_revision),
      code: String(o.code),
      name: String(o.name),
      segment: String(o.segment),
      priceCents: Number(o.price_usd_cents),
      costCents:
        o.estimated_internal_cost_cents == null ? null : Number(o.estimated_internal_cost_cents),
      billing: String(o.billing),
      deliveryDays: o.delivery_business_days == null ? null : Number(o.delivery_business_days),
      revisions: Number(o.revision_rounds),
      stripePriceId: typeof o.stripe_price_id === "string" ? o.stripe_price_id : "",
      active: !!o.active,
      description: String(o.service_description ?? ""),
      deliverables: (Array.isArray(o.included_deliverables) ? o.included_deliverables : []).map(
        String,
      ),
      intakeRequirements: (Array.isArray(o.intake_requirements) ? o.intake_requirements : []).map(
        String,
      ),
      workflow: serviceWorkflowSchema.parse(o.production_workflow),
    })),
    plans: (plans.data ?? []).map((p) => ({
      revision: Number(p.catalogue_revision),
      slug: String(p.slug),
      name: String(p.name),
      priceCents: p.monthly_price_cents == null ? null : Number(p.monthly_price_cents),
      tagline: String(p.tagline),
      features: (Array.isArray(p.features) ? p.features : []).map(String),
      featured: !!p.featured,
      sortOrder: Number(p.sort_order),
      allowedStudios: (p.allowed_studios ?? []).map(String),
      deliveryModel: String(p.delivery_model),
      allowManualQualitySelection: p.allow_manual_quality_selection === true,
      monthlyCredits: Number(p.monthly_credits),
      stripeMonthlyPriceId: String(p.stripe_monthly_price_id ?? ""),
      checkoutEnabled: p.checkout_enabled === true,
    })),
    workspace: {
      name: String(workspace.data.name),
      dailyDemoQuota: Number(workspace.data.daily_demo_quota),
      dailySendCap: Number(workspace.data.daily_send_cap),
      timezone: String(workspace.data.timezone),
      revenueTargetCents: Number(workspace.data.monthly_revenue_target_cents),
    },
  };
}
export async function saveAdminOffer(input: {
  revision: number;
  code: string;
  name: string;
  segment: string;
  priceCents: number;
  costCents: number | null;
  billing: string;
  deliveryDays: number | null;
  revisions: number;
  stripePriceId: string;
  active: boolean;
  create: boolean;
  description: string;
  deliverables: string[];
  intakeRequirements: string[];
  workflow: ServiceWorkflowStep[];
}) {
  const ctx = await requirePlatformOwner();
  const { data: previous, error: readError } = await ctx.db
    .from("offers")
    .select("price_usd_cents,billing,stripe_price_id,catalogue_revision")
    .eq("code", input.code)
    .maybeSingle();
  if (readError) throw new Error("Could not verify existing offer");
  if (previous && previous.catalogue_revision !== input.revision)
    throw new Error("Service changed. Refresh before saving.");
  if (input.create === !!previous)
    throw new Error(input.create ? "Offer code already exists" : "Offer not found");
  // Existing Stripe prices are immutable. Detach an old mapping when local commercial terms change.
  const stripePriceId =
    previous &&
    (Number(previous.price_usd_cents) !== input.priceCents || previous.billing !== input.billing) &&
    previous.stripe_price_id === input.stripePriceId
      ? null
      : input.stripePriceId || null;
  if (
    input.workflow.some(
      (s) => s.deliverable !== null && !input.deliverables.includes(s.deliverable),
    )
  )
    throw new Error("Each linked workflow deliverable must match an included deliverable exactly.");
  const row = {
    name: input.name,
    segment: input.segment,
    price_usd_cents: input.priceCents,
    estimated_internal_cost_cents: input.costCents,
    billing: input.billing,
    delivery_business_days: input.deliveryDays,
    revision_rounds: input.revisions,
    stripe_price_id: stripePriceId,
    active: input.active,
    service_description: input.description,
    included_deliverables: input.deliverables,
    intake_requirements: input.intakeRequirements,
    production_workflow: input.workflow,
  };
  const mutation = input.create
    ? ctx.db.from("offers").insert({ code: input.code, ...row })
    : ctx.db
        .from("offers")
        .update(row)
        .eq("code", input.code)
        .eq("catalogue_revision", input.revision);
  const { data, error } = await mutation.select("code").single();
  if (error || !data)
    throw new Error("Offer could not be saved. Refresh and check the code and price mapping.");
  await appendConsoleEvent(ctx.db, {
    workspaceId: ctx.workspaceId,
    actor: `user:${ctx.userId}`,
    entity: "offer",
    type: "offer.updated",
    payload: {
      code: input.code,
      price_cents: input.priceCents,
      billing: input.billing,
      active: input.active,
    },
  });
  return { ok: true, checkoutMappingCleared: !!input.stripePriceId && !stripePriceId };
}
export async function saveAdminPlan(input: {
  revision: number;
  slug: string;
  name: string;
  priceCents: number | null;
  tagline: string;
  features: string[];
  featured: boolean;
  sortOrder: number;
  allowedStudios: string[];
  deliveryModel: string;
  allowManualQualitySelection: boolean;
  monthlyCredits: number;
  stripeMonthlyPriceId: string;
  checkoutEnabled: boolean;
}) {
  const ctx = await requirePlatformOwner();
  if (
    input.checkoutEnabled &&
    (!input.stripeMonthlyPriceId || !input.priceCents || !input.monthlyCredits)
  )
    throw new Error("Paid plans require a price mapping, monthly price and credit allowance");
  const { data, error } = await ctx.db
    .from("plans")
    .update({
      name: input.name,
      monthly_price_cents: input.priceCents,
      tagline: input.tagline,
      features: input.features,
      featured: input.featured,
      sort_order: input.sortOrder,
      allowed_studios: input.allowedStudios,
      delivery_model: input.deliveryModel,
      allow_manual_quality_selection: input.allowManualQualitySelection,
      monthly_credits: input.monthlyCredits,
      stripe_monthly_price_id: input.stripeMonthlyPriceId || null,
      checkout_enabled: input.checkoutEnabled,
    })
    .eq("slug", input.slug)
    .eq("catalogue_revision", input.revision)
    .select("slug")
    .single();
  if (error || !data) throw new Error("Plan could not be saved");
  await appendConsoleEvent(ctx.db, {
    workspaceId: ctx.workspaceId,
    actor: `user:${ctx.userId}`,
    entity: "plan",
    type: "plan.updated",
    payload: { slug: input.slug, price_cents: input.priceCents },
  });
  return { ok: true };
}
export async function saveAdminWorkspace(input: {
  name: string;
  dailyDemoQuota: number;
  dailySendCap: number;
  revenueTargetCents: number;
}) {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner access required");
  const { data, error } = await ctx.db
    .from("workspaces")
    .update({
      name: input.name,
      daily_demo_quota: input.dailyDemoQuota,
      daily_send_cap: input.dailySendCap,
      monthly_revenue_target_cents: input.revenueTargetCents,
    })
    .eq("id", ctx.workspaceId)
    .select("id")
    .single();
  if (error || !data) throw new Error("Workspace settings could not be saved");
  return { ok: true };
}

export async function saveCustomerAccess(input: {
  userId: string;
  planSlug: string;
  days: number;
  reason: string;
  revoke: boolean;
}) {
  const ctx = await requirePlatformOwner();
  const { data: user, error: userError } = await ctx.db.auth.admin.getUserById(input.userId);
  if (userError || !user.user)
    throw new Error("Customer account not found. Check the customer ID.");
  if (input.revoke) {
    const { error } = await ctx.db
      .from("customer_access_grants")
      .delete()
      .eq("user_id", input.userId);
    if (error) throw new Error("Access could not be revoked");
  } else {
    const { error } = await ctx.db.from("customer_access_grants").upsert({
      user_id: input.userId,
      plan_slug: input.planSlug,
      granted_by: ctx.userId,
      reason: input.reason,
      expires_at: new Date(Date.now() + input.days * 86400000).toISOString(),
      updated_at: new Date().toISOString(),
    });
    if (error) throw new Error("Access could not be saved. Check migration 0011.");
  }
  await appendConsoleEvent(ctx.db, {
    workspaceId: ctx.workspaceId,
    actor: `user:${ctx.userId}`,
    entity: "customer",
    entityId: input.userId,
    type: input.revoke ? "access.revoked" : "access.granted",
    payload: { plan_slug: input.planSlug, days: input.days, reason: input.reason },
  });
  return { ok: true };
}

export async function listAdminCustomers(page: number) {
  const ctx = await requirePlatformOwner();
  const { data, error } = await ctx.db.auth.admin.listUsers({ page, perPage: 30 });
  if (error) throw new Error("Could not load customer accounts");
  return {
    customers: data.users.map((u) => ({
      id: u.id,
      email: u.email ?? "(no email)",
      createdAt: u.created_at,
    })),
    hasNext: data.users.length === 30,
  };
}
export async function getAdminCustomer(userId: string) {
  const ctx = await requirePlatformOwner();
  const [account, grant, selection, balance, brand, projects] = await Promise.all([
    ctx.db.auth.admin.getUserById(userId),
    ctx.db
      .from("customer_access_grants")
      .select("plan_slug,expires_at,reason")
      .eq("user_id", userId)
      .maybeSingle(),
    ctx.db.from("plan_selections").select("plan_slug").eq("user_id", userId).maybeSingle(),
    ctx.db.rpc("customer_credit_balance", { p_user: userId }),
    ctx.db.from("brand_dna").select("brand_name").eq("user_id", userId).maybeSingle(),
    ctx.db
      .from("customer_projects")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId),
  ]);
  if (
    account.error ||
    !account.data.user ||
    grant.error ||
    selection.error ||
    balance.error ||
    brand.error ||
    projects.error
  )
    throw new Error("Could not verify customer details. Check migrations 0011 and 0013.");
  const credits = Number(balance.data);
  if (!Number.isSafeInteger(credits)) throw new Error("Invalid credit balance");
  return {
    id: userId,
    email: account.data.user.email ?? "(no email)",
    preferredPlan: selection.data?.plan_slug ?? null,
    accessPlan: grant.data?.plan_slug ?? null,
    expiresAt: grant.data?.expires_at ?? null,
    accessReason: grant.data?.reason ?? null,
    credits,
    brandName: brand.data?.brand_name ?? null,
    projectCount: projects.count ?? 0,
  };
}
export async function adjustAdminCustomerCredits(input: {
  userId: string;
  requestId: string;
  delta: number;
  reason: string;
}) {
  const ctx = await requirePlatformOwner();
  const { data: account, error: accountError } = await ctx.db.auth.admin.getUserById(input.userId);
  if (accountError || !account.user) throw new Error("Customer account not found");
  const { data, error } = await ctx.db.rpc("adjust_customer_credits", {
    p_workspace: ctx.workspaceId,
    p_actor: ctx.userId,
    p_user: input.userId,
    p_request: input.requestId,
    p_delta: input.delta,
    p_reason: input.reason,
  });
  if (error || !data)
    throw new Error(
      error?.message.includes("insufficient_credits")
        ? "Cannot remove more credits than the customer has."
        : "Adjustment not confirmed. Retry the same request or check the balance.",
    );
  return { balance: Number(data.balance), duplicate: !!data.duplicate };
}

export async function saveStudioCreditPrice(input: {
  operation: string;
  credits: number;
  revision: number;
}) {
  const ctx = await requirePlatformOwner();
  const { data, error } = await ctx.db.rpc("update_studio_credit_price", {
    p_workspace: ctx.workspaceId,
    p_actor: ctx.userId,
    p_operation: input.operation,
    p_credits: input.credits,
    p_revision: input.revision,
  });
  if (error || data !== true)
    throw new Error("Price changed or unavailable. Refresh settings before saving.");
  return { ok: true };
}
