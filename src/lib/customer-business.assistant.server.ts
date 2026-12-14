import {
  deriveBusinessActionPolicy,
  getActionTypeForCapability,
  getAgentForDepartment,
  getConnectorForAction,
  getConnectorForCapability,
  getDefaultCapabilityForAction,
  type BusinessActionType,
} from "@/domain/customer-business";
import { getCapability, UNIVERSAL_CAPABILITY_REGISTRY } from "@/domain/capability-registry";
import { executeIntelligentTask } from "@/services/trinity-intelligence.server";
import { getConsoleAdminClient } from "@/services/supabase-console.server";
import { requireCustomerUserId } from "./customer-auth.server";
import { mapProfile } from "./customer-business.mapping";
import { appendActivity } from "./customer-business.workspace.server";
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
