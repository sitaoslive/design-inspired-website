import {
  type BusinessConnectionStatus,
  type CustomerBusinessMessage,
  type BusinessConnectorKey,
  type CustomerBusinessProfile,
  type CustomerBusinessProfileInput,
  type CustomerBusinessWorkspaceData,
  type CustomerBusinessGoalInput,
} from "@/domain/customer-business";
import { getConsoleAdminClient, isMissingTableError } from "@/services/supabase-console.server";
import { requireCustomerUserId } from "./customer-auth.server";
import {
  emptyWorkspace,
  mapActivity,
  mapApproval,
  mapConnection,
  mapGoal,
  mapMessage,
  mapProfile,
  mapTask,
} from "./customer-business.mapping";

function readString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export async function appendActivity(
  db: ReturnType<typeof getConsoleAdminClient>,
  userId: string,
  eventType: string,
  title: string,
  summary: string,
  metadata: Record<string, unknown> = {},
): Promise<void> {
  const { error } = await db.from("customer_business_activity").insert({
    user_id: userId,
    event_type: eventType,
    title,
    summary,
    metadata,
  });
  if (error) throw new Error("Business activity could not be recorded");
}

export async function getCustomerBusinessWorkspace(): Promise<CustomerBusinessWorkspaceData> {
  const userId = await requireCustomerUserId();
  const db = getConsoleAdminClient();
  const profileResult = await db
    .from("customer_business_profiles")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();
  if (profileResult.error) {
    if (isMissingTableError(profileResult.error)) return emptyWorkspace(true);
    throw new Error("Business workspace could not be loaded");
  }

  const [
    goalsResult,
    tasksResult,
    approvalsResult,
    activityResult,
    connectionsResult,
    conversationsResult,
  ] = await Promise.all([
    db
      .from("customer_business_goals")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(30),
    db
      .from("customer_business_tasks")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(30),
    db
      .from("customer_business_approvals")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(30),
    db
      .from("customer_business_activity")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(40),
    db
      .from("customer_business_connections")
      .select("*")
      .eq("user_id", userId)
      .order("provider_key"),
    db
      .from("customer_business_conversations")
      .select("id,title,updated_at")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false })
      .limit(1),
  ]);
  if (
    goalsResult.error ||
    tasksResult.error ||
    approvalsResult.error ||
    activityResult.error ||
    connectionsResult.error ||
    conversationsResult.error
  ) {
    throw new Error("Business workspace data is temporarily unavailable");
  }

  const conversationId = conversationsResult.data?.[0]?.id
    ? String(conversationsResult.data[0].id)
    : null;
  let messages: CustomerBusinessMessage[] = [];
  if (conversationId) {
    const messageResult = await db
      .from("customer_business_messages")
      .select("*")
      .eq("conversation_id", conversationId)
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(30);
    if (messageResult.error) throw new Error("MUSE conversation could not be loaded");
    messages = (messageResult.data ?? []).toReversed().map(mapMessage);
  }

  const goals = (goalsResult.data ?? []).map(mapGoal);
  let tasks = (tasksResult.data ?? []).map(mapTask);
  let approvals = (approvalsResult.data ?? []).map(mapApproval);
  const activity = (activityResult.data ?? []).map(mapActivity);
  const connections = (connectionsResult.data ?? []).map(mapConnection);
  const connectedKeys = new Set(
    connections
      .filter((connection) => connection.status === "connected")
      .map((connection) => connection.providerKey),
  );
  const newlyReadyApprovals = approvals.filter(
    (approval) =>
      approval.status === "needs_connection" &&
      approval.connectorKey !== null &&
      connectedKeys.has(approval.connectorKey),
  );
  if (newlyReadyApprovals.length > 0) {
    const taskIds = newlyReadyApprovals.map((approval) => approval.taskId);
    const taskUpdate = await db
      .from("customer_business_tasks")
      .update({
        status: "awaiting_approval",
        approval_status: "pending",
        blocked_reason: null,
        updated_at: new Date().toISOString(),
      })
      .eq("user_id", userId)
      .eq("approval_status", "needs_connection")
      .eq("status", "blocked")
      .in("id", taskIds)
      .select("id");
    if (taskUpdate.error)
      throw new Error("Newly connected tasks could not be moved to the approval desk");
    const readyTaskSet = new Set((taskUpdate.data ?? []).map((row) => String(row.id)));
    const approvalsToActivate = newlyReadyApprovals.filter((approval) =>
      readyTaskSet.has(approval.taskId),
    );
    if (approvalsToActivate.length > 0) {
      const approvalIds = approvalsToActivate.map((approval) => approval.id);
      const approvalUpdate = await db
        .from("customer_business_approvals")
        .update({
          status: "pending",
          execution_status: "not_started",
          updated_at: new Date().toISOString(),
        })
        .eq("user_id", userId)
        .eq("status", "needs_connection")
        .in("id", approvalIds)
        .select("id");
      if (approvalUpdate.error || (approvalUpdate.data ?? []).length !== approvalIds.length) {
        const { error: approvalRollbackError } = await db
          .from("customer_business_approvals")
          .update({
            status: "needs_connection",
            execution_status: "waiting_for_connection",
            updated_at: new Date().toISOString(),
          })
          .eq("user_id", userId)
          .eq("status", "pending")
          .in("id", approvalIds);
        const { error: rollbackError } = await db
          .from("customer_business_tasks")
          .update({
            status: "blocked",
            approval_status: "needs_connection",
            blocked_reason:
              "A verified integration connection is required before this action can be reviewed.",
            updated_at: new Date().toISOString(),
          })
          .eq("user_id", userId)
          .eq("status", "awaiting_approval")
          .eq("approval_status", "pending")
          .in("id", [...readyTaskSet]);
        if (rollbackError || approvalRollbackError)
          throw new Error("Connection activation is inconsistent; support recovery is required.");
        throw new Error("Approvals could not be activated after the connection was verified.");
      }
      const readyIds = new Set(approvalIds);
      approvals = approvals.map((approval) =>
        readyIds.has(approval.id) ? { ...approval, status: "pending" } : approval,
      );
      tasks = tasks.map((task) =>
        readyTaskSet.has(task.id)
          ? { ...task, status: "awaiting_approval", approvalStatus: "pending", blockedReason: null }
          : task,
      );
    }
  }
  const profile = mapProfile(profileResult.data);

  return {
    setupRequired: false,
    profile,
    goals,
    tasks,
    approvals,
    activity,
    connections,
    conversationId,
    messages,
    summary: {
      openTasks: tasks.filter((task) => !["completed", "cancelled"].includes(task.status)).length,
      activeGoals: goals.filter((goal) => goal.status === "active").length,
      pendingApprovals: approvals.filter(
        (approval) => approval.status === "pending" || approval.status === "needs_connection",
      ).length,
      connectedApps: connections.filter((connection) => connection.status === "connected").length,
      requestedConnections: connections.filter((connection) => connection.status === "requested")
        .length,
    },
  };
}

export async function saveCustomerBusinessProfile(
  input: CustomerBusinessProfileInput,
): Promise<CustomerBusinessProfile> {
  const userId = await requireCustomerUserId();
  const db = getConsoleAdminClient();
  if (!/^[A-Za-z]{3}$/.test(input.currency.trim()))
    throw new Error("Enter a valid three-letter reporting currency");
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: input.timezone.trim() }).format();
  } catch {
    throw new Error("Enter a valid IANA time zone, such as America/Bogota");
  }
  let websiteUrl = input.websiteUrl.trim();
  if (websiteUrl) {
    let parsed: URL;
    try {
      parsed = new URL(websiteUrl);
    } catch {
      throw new Error("Enter a valid website address");
    }
    if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) {
      throw new Error("Website must use a public HTTP or HTTPS address");
    }
    websiteUrl = parsed.toString();
  }
  const { data, error } = await db
    .from("customer_business_profiles")
    .upsert(
      {
        user_id: userId,
        business_name: input.businessName.trim(),
        website_url: websiteUrl,
        industry: input.industry.trim(),
        description: input.description.trim(),
        target_customer: input.targetCustomer.trim(),
        primary_goal: input.primaryGoal.trim(),
        company_size: input.companySize.trim(),
        currency: input.currency.trim().toUpperCase(),
        timezone: input.timezone.trim(),
        onboarding_completed: true,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" },
    )
    .select("*")
    .single();
  if (error || !data) throw new Error("Business profile could not be saved");

  const facts = [
    { fact_key: "business_name", category: "business", fact_value: input.businessName },
    { fact_key: "website_url", category: "business", fact_value: websiteUrl },
    { fact_key: "industry", category: "business", fact_value: input.industry },
    { fact_key: "description", category: "business", fact_value: input.description },
    { fact_key: "target_customer", category: "audience", fact_value: input.targetCustomer },
    { fact_key: "primary_goal", category: "commercial", fact_value: input.primaryGoal },
  ]
    .filter((fact) => fact.fact_value.trim().length > 0)
    .map((fact) => ({
      user_id: userId,
      fact_key: fact.fact_key,
      category: fact.category,
      fact_value: fact.fact_value.trim(),
      provenance: "customer_confirmed",
      confidence: 1,
      source: "business_onboarding",
      is_active: true,
      updated_at: new Date().toISOString(),
    }));
  const { error: memoryError } = await db
    .from("customer_business_memory")
    .upsert(facts, { onConflict: "user_id,fact_key" });
  if (memoryError) throw new Error("Confirmed business knowledge could not be saved");
  const managedFactKeys = [
    "business_name",
    "website_url",
    "industry",
    "description",
    "target_customer",
    "primary_goal",
  ];
  const activeFactKeys = new Set(facts.map((fact) => fact.fact_key));
  const staleFactKeys = managedFactKeys.filter((key) => !activeFactKeys.has(key));
  if (staleFactKeys.length > 0) {
    const { error: staleMemoryError } = await db
      .from("customer_business_memory")
      .update({
        is_active: false,
        updated_at: new Date().toISOString(),
      })
      .eq("user_id", userId)
      .in("fact_key", staleFactKeys);
    if (staleMemoryError)
      throw new Error(
        "Business profile saved, but stale Company Brain facts could not be deactivated",
      );
  }
  await appendActivity(
    db,
    userId,
    "profile_updated",
    "Business profile updated",
    "Trinity's Company Brain now includes the latest customer-confirmed business information.",
  );
  const profile = mapProfile(data);
  if (!profile) throw new Error("Saved business profile is invalid");
  return profile;
}

export async function createCustomerBusinessGoal(
  input: CustomerBusinessGoalInput,
): Promise<{ id: string }> {
  const userId = await requireCustomerUserId();
  const db = getConsoleAdminClient();
  const { data, error } = await db
    .from("customer_business_goals")
    .insert({
      user_id: userId,
      title: input.title.trim(),
      description: input.description.trim(),
      metric: input.metric.trim(),
      target_value: input.targetValue ?? null,
      due_date: input.dueDate ?? null,
      priority: input.priority,
      status: "active",
    })
    .select("id")
    .single();
  if (error || !data) throw new Error("Business goal could not be created");
  await appendActivity(db, userId, "goal_created", "New business goal added", input.title.trim());
  return { id: String(data.id) };
}

export async function updateCustomerBusinessTask(input: {
  taskId: string;
  status: "in_progress" | "completed" | "cancelled";
}): Promise<{ ok: boolean }> {
  const userId = await requireCustomerUserId();
  const db = getConsoleAdminClient();
  const { data: currentTask, error: readError } = await db
    .from("customer_business_tasks")
    .select("id,title,status,requires_approval")
    .eq("id", input.taskId)
    .eq("user_id", userId)
    .maybeSingle();
  if (readError || !currentTask) throw new Error("Task not found");
  if (currentTask.requires_approval) {
    throw new Error("Approval-gated actions are managed from the approval desk, not the task list");
  }
  if (currentTask.status !== "open" && currentTask.status !== "in_progress") {
    throw new Error("Only internal tasks that are open or in progress can be updated here");
  }
  const { data, error } = await db
    .from("customer_business_tasks")
    .update({
      status: input.status,
      completed_at: input.status === "completed" ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", input.taskId)
    .eq("user_id", userId)
    .select("id,title")
    .maybeSingle();
  if (error || !data) throw new Error("Task not found or could not be updated");
  await appendActivity(
    db,
    userId,
    "task_updated",
    input.status === "completed" ? "Task completed" : "Task updated",
    String(data.title),
  );
  return { ok: true };
}

export async function decideCustomerBusinessApproval(input: {
  approvalId: string;
  decision: "approved" | "rejected";
  note: string;
}): Promise<{ ok: boolean; executionStatus: string }> {
  const userId = await requireCustomerUserId();
  const db = getConsoleAdminClient();
  const { data: approval, error: readError } = await db
    .from("customer_business_approvals")
    .select("*")
    .eq("id", input.approvalId)
    .eq("user_id", userId)
    .maybeSingle();
  if (readError || !approval) throw new Error("Approval is unavailable");
  if (approval.status === "needs_connection")
    throw new Error("Connect the required service before authorising this action");
  if (approval.status !== "pending") throw new Error("This approval has already been decided");
  const connectorKey = readString(approval.connector_key);
  if (!connectorKey) throw new Error("This action has no verified connector");
  const { data: activeConnection, error: connectionError } = await db
    .from("customer_business_connections")
    .select("id")
    .eq("user_id", userId)
    .eq("provider_key", connectorKey)
    .eq("status", "connected")
    .maybeSingle();
  if (connectionError || !activeConnection)
    throw new Error("The required integration is no longer connected");

  const executionStatus =
    input.decision === "approved" ? "awaiting_connector_handler" : "not_started";
  const { error: updateError } = await db
    .from("customer_business_approvals")
    .update({
      status: input.decision,
      execution_status: executionStatus,
      decision_note: input.note.trim() || null,
      reviewed_by: userId,
      reviewed_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", input.approvalId)
    .eq("user_id", userId)
    .eq("status", "pending");
  if (updateError) throw new Error("Approval decision could not be saved");

  const taskStatus = input.decision === "approved" ? "blocked" : "cancelled";
  const blockedReason =
    input.decision === "approved"
      ? "Approved by the business owner. No external action has run; a verified customer connector execution handler is still required."
      : "Rejected by the business owner.";
  const { error: taskUpdateError } = await db
    .from("customer_business_tasks")
    .update({
      status: taskStatus,
      approval_status: input.decision,
      blocked_reason: blockedReason,
      updated_at: new Date().toISOString(),
    })
    .eq("id", String(approval.task_id))
    .eq("user_id", userId);
  if (taskUpdateError) {
    const { error: rollbackError } = await db
      .from("customer_business_approvals")
      .update({
        status: "pending",
        execution_status: "not_started",
        decision_note: null,
        reviewed_by: null,
        reviewed_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", input.approvalId)
      .eq("user_id", userId)
      .eq("status", input.decision);
    if (rollbackError)
      throw new Error("Approval and task state are inconsistent; support recovery is required.");
    throw new Error("The task could not be updated, so the approval decision was rolled back.");
  }
  await appendActivity(
    db,
    userId,
    input.decision === "approved" ? "action_authorised" : "action_rejected",
    input.decision === "approved" ? "Action authorised" : "Action rejected",
    input.decision === "approved"
      ? "Authorisation recorded; no external action was executed."
      : "The proposed external action was rejected.",
  );
  return { ok: true, executionStatus };
}

export async function requestCustomerBusinessConnection(
  providerKey: BusinessConnectorKey,
): Promise<{ status: BusinessConnectionStatus }> {
  const userId = await requireCustomerUserId();
  const db = getConsoleAdminClient();
  const { data: existing, error: readError } = await db
    .from("customer_business_connections")
    .select("status")
    .eq("user_id", userId)
    .eq("provider_key", providerKey)
    .maybeSingle();
  if (readError) throw new Error("Connection status could not be checked");
  if (existing?.status === "connected") return { status: "connected" };
  const now = new Date().toISOString();
  const { error } = await db.from("customer_business_connections").upsert(
    {
      user_id: userId,
      provider_key: providerKey,
      status: "requested",
      requested_at: now,
      updated_at: now,
    },
    { onConflict: "user_id,provider_key" },
  );
  if (error) throw new Error("Connection request could not be recorded");
  await appendActivity(
    db,
    userId,
    "connection_requested",
    "Integration connection requested",
    providerKey,
  );
  return { status: "requested" };
}
