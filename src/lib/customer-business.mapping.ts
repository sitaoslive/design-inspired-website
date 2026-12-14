import type {
  BusinessActionType,
  BusinessApprovalStatus,
  BusinessConnectionStatus,
  BusinessConnectorKey,
  BusinessDepartment,
  BusinessPriority,
  BusinessTaskStatus,
  CustomerBusinessActivity,
  CustomerBusinessApproval,
  CustomerBusinessConnection,
  CustomerBusinessGoal,
  CustomerBusinessMessage,
  CustomerBusinessProfile,
  CustomerBusinessTask,
  CustomerBusinessWorkspaceData,
} from "@/domain/customer-business";

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value));
}

function readString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function readNullableString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function readNumber(value: unknown): number | null {
  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim()
        ? Number(value)
        : null;
  return parsed !== null && Number.isFinite(parsed) ? parsed : null;
}

function readPriority(value: unknown): BusinessPriority {
  return value === "low" || value === "high" || value === "urgent" ? value : "normal";
}

function readDepartment(value: unknown): BusinessDepartment {
  if (
    value === "strategy" ||
    value === "sales" ||
    value === "marketing" ||
    value === "customer_success" ||
    value === "finance" ||
    value === "research"
  )
    return value;
  return "operations";
}

function readTaskStatus(value: unknown): BusinessTaskStatus {
  if (
    value === "in_progress" ||
    value === "awaiting_approval" ||
    value === "blocked" ||
    value === "completed" ||
    value === "cancelled"
  )
    return value;
  return "open";
}

function readActionType(value: unknown): BusinessActionType {
  if (
    value === "external_message" ||
    value === "crm_update" ||
    value === "publish_content" ||
    value === "financial_transaction" ||
    value === "research" ||
    value === "creative_generation" ||
    value === "integration_setup"
  )
    return value;
  return "internal_task";
}

function readApprovalStatus(value: unknown): BusinessApprovalStatus {
  if (
    value === "needs_connection" ||
    value === "pending" ||
    value === "approved" ||
    value === "rejected" ||
    value === "executed" ||
    value === "failed"
  )
    return value;
  return "not_required";
}

function readConnectionStatus(value: unknown): BusinessConnectionStatus {
  if (value === "connected" || value === "degraded" || value === "failed" || value === "revoked") {
    return value;
  }
  return "requested";
}

function readConnectorKey(value: unknown): BusinessConnectorKey | null {
  const keys: BusinessConnectorKey[] = [
    "google_workspace",
    "shopify",
    "stripe",
    "hubspot",
    "gohighlevel",
    "slack",
    "quickbooks",
    "xero",
    "clickup",
    "meta",
    "mailchimp",
    "apify",
    "fal_ai",
    "ltx_studio",
    "framer",
  ];
  if (typeof value !== "string") return null;
  return keys.find((key) => key === value) ?? null;
}

export function mapProfile(value: unknown): CustomerBusinessProfile | null {
  if (!value) return null;
  const row = asRecord(value);
  const id = readString(row["id"]);
  const businessName = readString(row["business_name"]);
  if (!id || !businessName) return null;
  return {
    id,
    businessName,
    websiteUrl: readString(row["website_url"]),
    industry: readString(row["industry"]),
    description: readString(row["description"]),
    targetCustomer: readString(row["target_customer"]),
    primaryGoal: readString(row["primary_goal"]),
    companySize: readString(row["company_size"]),
    currency: readString(row["currency"], "USD"),
    timezone: readString(row["timezone"], "America/Bogota"),
    onboardingCompleted: Boolean(row["onboarding_completed"]),
    updatedAt: readString(row["updated_at"]),
  };
}

export function mapGoal(value: unknown): CustomerBusinessGoal {
  const row = asRecord(value);
  return {
    id: readString(row["id"]),
    title: readString(row["title"]),
    description: readString(row["description"]),
    metric: readString(row["metric"]),
    targetValue: readNumber(row["target_value"]),
    currentValue: readNumber(row["current_value"]),
    dueDate: readNullableString(row["due_date"]),
    priority: readPriority(row["priority"]),
    status: row["status"] === "paused" || row["status"] === "completed" ? row["status"] : "active",
    createdAt: readString(row["created_at"]),
  };
}

export function mapTask(value: unknown): CustomerBusinessTask {
  const row = asRecord(value);
  return {
    id: readString(row["id"]),
    title: readString(row["title"]),
    description: readString(row["description"]),
    department: readDepartment(row["department"]),
    priority: readPriority(row["priority"]),
    status: readTaskStatus(row["status"]),
    actionType: readActionType(row["action_type"]),
    capabilityId: readNullableString(row["capability_id"]),
    connectorKey: readConnectorKey(row["connector_key"]),
    approvalStatus: readApprovalStatus(row["approval_status"]),
    blockedReason: readNullableString(row["blocked_reason"]),
    dueAt: readNullableString(row["due_at"]),
    createdAt: readString(row["created_at"]),
  };
}

export function mapApproval(value: unknown): CustomerBusinessApproval {
  const row = asRecord(value);
  const status = readApprovalStatus(row["status"]);
  return {
    id: readString(row["id"]),
    taskId: readString(row["task_id"]),
    title: readString(row["title"]),
    summary: readString(row["summary"]),
    actionType: readActionType(row["action_type"]),
    connectorKey: readConnectorKey(row["connector_key"]),
    status: status === "not_required" ? "pending" : status,
    executionStatus: readString(row["execution_status"], "not_started"),
    createdAt: readString(row["created_at"]),
  };
}

export function mapConnection(value: unknown): CustomerBusinessConnection {
  const row = asRecord(value);
  return {
    providerKey: readConnectorKey(row["provider_key"]) ?? "google_workspace",
    status: readConnectionStatus(row["status"]),
    externalAccountName: readNullableString(row["external_account_name"]),
    lastSyncedAt: readNullableString(row["last_synced_at"]),
    lastError: readNullableString(row["last_error"]),
    requestedAt: readNullableString(row["requested_at"]),
  };
}

export function mapActivity(value: unknown): CustomerBusinessActivity {
  const row = asRecord(value);
  return {
    id: readString(row["id"]),
    eventType: readString(row["event_type"]),
    title: readString(row["title"]),
    summary: readString(row["summary"]),
    createdAt: readString(row["created_at"]),
  };
}

export function mapMessage(value: unknown): CustomerBusinessMessage {
  const row = asRecord(value);
  return {
    id: readString(row["id"]),
    role: row["role"] === "user" ? "user" : "assistant",
    content: readString(row["content"]),
    createdAt: readString(row["created_at"]),
  };
}

export function emptyWorkspace(setupRequired: boolean): CustomerBusinessWorkspaceData {
  return {
    setupRequired,
    profile: null,
    goals: [],
    tasks: [],
    approvals: [],
    activity: [],
    connections: [],
    conversationId: null,
    messages: [],
    summary: {
      openTasks: 0,
      activeGoals: 0,
      pendingApprovals: 0,
      connectedApps: 0,
      requestedConnections: 0,
    },
  };
}
