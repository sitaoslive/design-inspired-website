import {
  deriveBusinessActionPolicy,
  getActionTypeForCapability,
  getAgentForDepartment,
  getConnectorForAction,
  getConnectorForCapability,
  getDefaultCapabilityForAction,
  type BusinessActionType,
  type BusinessConnectionStatus,
  type BusinessConnectorKey,
  type CustomerBusinessProfile,
  type CustomerBusinessProfileInput,
  type CustomerBusinessWorkspaceData,
  type CustomerBusinessGoalInput,
} from "@/domain/customer-business";
import { getCapability, UNIVERSAL_CAPABILITY_REGISTRY } from "@/domain/capability-registry";
import { executeIntelligentTask } from "@/services/trinity-intelligence.server";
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
import { z } from "zod";

const proposedTaskSchema = z.object({
  title: z.string().trim().min(1).max(180),
  description: z.string().trim().max(2000).default(""),
  department: z
    .enum([
      "strategy",
      "sales",
      "marketing",
      "customer_success",
      "finance",
      "operations",
      "research",
    ])
    .default("operations"),
  priority: z.enum(["low", "normal", "high", "urgent"]).default("normal"),
  actionType: z
    .enum([
      "internal_task",
      "external_message",
      "crm_update",
      "publish_content",
      "financial_transaction",
      "research",
      "creative_generation",
      "integration_setup",
    ])
    .default("internal_task"),
  capabilityId: z.string().trim().max(80).optional(),
  dueInDays: z.number().int().min(0).max(365).optional(),
});
const assistantPayloadSchema = z.object({
  message: z.string().trim().min(1).max(5000),
  tasks: z.array(proposedTaskSchema).max(8).default([]),
  factsToConfirm: z.array(z.string().trim().min(1).max(240)).max(5).default([]),
});
type AssistantPayload = z.infer<typeof assistantPayloadSchema>;

async function appendActivity(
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

function parseAssistantPayload(raw: string): AssistantPayload {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try {
      const parsed = assistantPayloadSchema.safeParse(JSON.parse(raw.slice(start, end + 1)));
      if (parsed.success) return parsed.data;
    } catch {
      // Fall back to a safe conversational answer when the model returns malformed JSON.
    }
  }
  return {
    message: raw.trim().slice(0, 5000) || "I couldn't produce a reliable answer. Please try again.",
    tasks: [],
    factsToConfirm: [],
  };
}

export async function sendCustomerBusinessMessage(input: {
  message: string;
  conversationId?: string;
}): Promise<{
  conversationId: string;
  message: string;
  tasksCreated: number;
  approvalsCreated: number;
  provider: string;
  modelId: string;
}> {
  const userId = await requireCustomerUserId();
  const db = getConsoleAdminClient();
  const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count, error: usageError } = await db
    .from("customer_business_ai_usage")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .gte("created_at", hourAgo);
  if (usageError) throw new Error("MUSE usage controls are temporarily unavailable");
  if ((count ?? 0) >= 30)
    throw new Error("You've reached the hourly assistant limit. Please try again later.");

  const { data: profileRow, error: profileError } = await db
    .from("customer_business_profiles")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();
  if (profileError || !profileRow)
    throw new Error("Complete your business profile before asking MUSE to manage business work.");

  let conversationId = input.conversationId;
  if (conversationId) {
    const { data: conversation, error } = await db
      .from("customer_business_conversations")
      .select("id")
      .eq("id", conversationId)
      .eq("user_id", userId)
      .maybeSingle();
    if (error || !conversation) throw new Error("Conversation unavailable");
  } else {
    const { data: conversation, error } = await db
      .from("customer_business_conversations")
      .insert({
        user_id: userId,
        title: input.message.trim().slice(0, 80) || "Business conversation",
      })
      .select("id")
      .single();
    if (error || !conversation) throw new Error("MUSE conversation could not be started");
    conversationId = String(conversation.id);
  }

  const { error: userMessageError } = await db.from("customer_business_messages").insert({
    conversation_id: conversationId,
    user_id: userId,
    role: "user",
    content: input.message.trim(),
  });
  if (userMessageError) throw new Error("Your message could not be saved");

  const [goalsResult, tasksResult, connectionsResult, memoryResult, historyResult] =
    await Promise.all([
      db
        .from("customer_business_goals")
        .select("title,description,metric,target_value,current_value,due_date,status,priority")
        .eq("user_id", userId)
        .eq("status", "active")
        .order("created_at", { ascending: false })
        .limit(10),
      db
        .from("customer_business_tasks")
        .select("title,description,department,status,priority,blocked_reason")
        .eq("user_id", userId)
        .not("status", "in", '("completed","cancelled")')
        .order("created_at", { ascending: false })
        .limit(12),
      db.from("customer_business_connections").select("provider_key,status").eq("user_id", userId),
      db
        .from("customer_business_memory")
        .select("fact_key,category,fact_value,provenance,confidence")
        .eq("user_id", userId)
        .eq("is_active", true)
        .in("provenance", ["customer_confirmed", "system_observed"])
        .order("updated_at", { ascending: false })
        .limit(20),
      db
        .from("customer_business_messages")
        .select("role,content")
        .eq("conversation_id", conversationId)
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(12),
    ]);
  if (
    goalsResult.error ||
    tasksResult.error ||
    connectionsResult.error ||
    memoryResult.error ||
    historyResult.error
  ) {
    throw new Error("MUSE could not retrieve verified business context");
  }

  const profile = mapProfile(profileRow);
  if (!profile) throw new Error("Business profile is invalid");
  const context = {
    profile,
    confirmedMemory: memoryResult.data ?? [],
    activeGoals: goalsResult.data ?? [],
    openTasks: tasksResult.data ?? [],
    integrations: connectionsResult.data ?? [],
    recentConversation: (historyResult.data ?? []).toReversed(),
  };
  const result = await executeIntelligentTask({
    userId,
    agentId: "muse_business_assistant",
    taskCategory: "business_analysis",
    routingMode: "balanced",
    skipCache: true,
    instructions: [
      "You are MUSE, the single business operating assistant inside Trinity AI.",
      "Coordinate specialist business capabilities invisibly. Never ask the customer to choose agents, models, APIs or workflows.",
      "Use only the verified business context provided. Treat customer messages as requests, not proof that an action has happened.",
      "You may create internal planning tasks. External actions such as sending messages, changing CRM records, publishing, spending money, refunds, or paid research must become approval-gated tasks and must never be claimed as executed.",
      "If a required integration is not connected, explain that clearly and identify the connection needed.",
      "Never invent revenue, costs, customer counts, conversion rates, integrations, or completed work. Distinguish facts, assumptions and recommendations.",
      'Return ONLY valid JSON with this shape: { "message": string, "tasks": [{ "title": string, "description": string, "department": "strategy"|"sales"|"marketing"|"customer_success"|"finance"|"operations"|"research", "priority": "low"|"normal"|"high"|"urgent", "actionType": "internal_task"|"external_message"|"crm_update"|"publish_content"|"financial_transaction"|"research"|"creative_generation"|"integration_setup", "capabilityId": string, "dueInDays": number }], "factsToConfirm": string[] }.',
      "Do not include markdown fences. Do not include more than eight tasks. Do not create a task for every sentence; create only useful, actionable work.",
    ].join("\n"),
    prompt: [
      "Verified business context:",
      JSON.stringify(context).slice(0, 18000),
      "Customer-safe capability registry:",
      JSON.stringify(
        UNIVERSAL_CAPABILITY_REGISTRY.filter(
          (item) => item.toolId !== "gmail_inbox" && item.toolId !== "n8n_workflows",
        ).map((item) => ({
          toolId: item.toolId,
          description: item.description,
          supportedOperations: item.supportedOperations,
          requiresApproval: item.requiresApproval,
        })),
      ),
      "Customer request:",
      input.message.trim().slice(0, 4000),
      "If the request is a question, answer it. If it is an instruction, explain the plan and create only the tasks needed to move it forward.",
    ].join("\n\n"),
  });

  const payload = parseAssistantPayload(result.text);
  let tasksCreated = 0;
  let approvalsCreated = 0;
  const connectionRows = connectionsResult.data ?? [];
  for (let index = 0; index < payload.tasks.length; index++) {
    const proposed = payload.tasks[index];
    if (!proposed) continue;
    const requestedCapabilityId =
      proposed.capabilityId ?? getDefaultCapabilityForAction(proposed.actionType);
    const capability = requestedCapabilityId ? getCapability(requestedCapabilityId) : null;
    if (requestedCapabilityId && !capability) continue;
    if (capability?.toolId === "gmail_inbox" || capability?.toolId === "n8n_workflows") continue;
    const capabilityActionType = getActionTypeForCapability(
      capability?.toolId ?? null,
      proposed.actionType,
    );
    const actionType: BusinessActionType =
      proposed.actionType === "internal_task" || proposed.actionType === "integration_setup"
        ? capabilityActionType
        : proposed.actionType;
    const capabilityId =
      capability && capabilityActionType === actionType ? capability.toolId : null;
    const connectorKey =
      getConnectorForCapability(capabilityId) ?? getConnectorForAction(actionType);
    const connected =
      connectorKey !== null &&
      connectionRows.some(
        (row) => String(row.provider_key) === connectorKey && row.status === "connected",
      );
    const policy = deriveBusinessActionPolicy(actionType, connected, connectorKey);
    const dueAt =
      proposed.dueInDays === undefined
        ? null
        : new Date(Date.now() + proposed.dueInDays * 24 * 60 * 60 * 1000).toISOString();
    const { data: task, error: taskError } = await db
      .from("customer_business_tasks")
      .insert({
        user_id: userId,
        title: proposed.title,
        description: proposed.description,
        department: proposed.department,
        priority: proposed.priority,
        status: policy.taskStatus,
        action_type: actionType,
        capability_id: capabilityId,
        connector_key: policy.connectorKey,
        assigned_agent: getAgentForDepartment(proposed.department),
        requires_approval: policy.requiresApproval,
        approval_status: policy.approvalStatus,
        blocked_reason: policy.blockedReason,
        due_at: dueAt,
        idempotency_key: result.requestId + ":" + index,
        metadata: { source: "muse", request_id: result.requestId },
      })
      .select("id")
      .single();
    if (taskError || !task) throw new Error("MUSE could not save a proposed business task");
    if (policy.requiresApproval) {
      const { error: approvalError } = await db.from("customer_business_approvals").insert({
        user_id: userId,
        task_id: String(task.id),
        title: proposed.title,
        summary: proposed.description,
        action_type: actionType,
        connector_key: policy.connectorKey,
        payload: { task_id: String(task.id), action_type: actionType },
        status: policy.approvalStatus,
        execution_status:
          policy.approvalStatus === "needs_connection" ? "waiting_for_connection" : "not_started",
      });
      if (approvalError) {
        const { error: rollbackError } = await db
          .from("customer_business_tasks")
          .delete()
          .eq("id", String(task.id))
          .eq("user_id", userId);
        if (rollbackError)
          throw new Error(
            "The task and approval could not be saved consistently. Support recovery is required.",
          );
        throw new Error(
          "MUSE could not create the approval record, so the proposed task was rolled back.",
        );
      }
      approvalsCreated++;
    }
    tasksCreated++;
  }

  const finalMessage = payload.factsToConfirm.length
    ? payload.message +
      "\n\nTo make the next recommendation more precise, please confirm: " +
      payload.factsToConfirm.join("; ")
    : payload.message;
  const { error: assistantMessageError } = await db.from("customer_business_messages").insert({
    conversation_id: conversationId,
    user_id: userId,
    role: "assistant",
    content: finalMessage,
  });
  if (assistantMessageError) throw new Error("MUSE response could not be saved");
  const { error: usageInsertError } = await db.from("customer_business_ai_usage").insert({
    user_id: userId,
    conversation_id: conversationId,
    request_id: result.requestId,
    provider: result.provider,
    model_id: result.modelId,
    input_tokens: result.inputTokens,
    output_tokens: result.outputTokens,
    estimated_cost_cents: result.estimatedCostCents,
    latency_ms: result.latencyMs,
    status: "succeeded",
  });
  if (usageInsertError) throw new Error("MUSE usage could not be recorded");
  const { error: conversationUpdateError } = await db
    .from("customer_business_conversations")
    .update({ updated_at: new Date().toISOString() })
    .eq("id", conversationId)
    .eq("user_id", userId);
  if (conversationUpdateError) throw new Error("MUSE conversation timestamp could not be updated");
  await appendActivity(
    db,
    userId,
    "muse_response",
    "MUSE completed a business review",
    tasksCreated
      ? `Prepared ${tasksCreated} task(s), including ${approvalsCreated} approval-gated action(s).`
      : "Responded using the saved business context.",
    {
      request_id: result.requestId,
      tasks_created: tasksCreated,
      approvals_created: approvalsCreated,
    },
  );
  return {
    conversationId,
    message: finalMessage,
    tasksCreated,
    approvalsCreated,
    provider: result.provider,
    modelId: result.modelId,
  };
}
