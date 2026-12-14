export type BusinessTab = "home" | "business" | "activity" | "approvals" | "settings";

export type BusinessDepartment =
  "strategy" | "sales" | "marketing" | "customer_success" | "finance" | "operations" | "research";

export type BusinessPriority = "low" | "normal" | "high" | "urgent";
export type BusinessTaskStatus =
  "open" | "in_progress" | "awaiting_approval" | "blocked" | "completed" | "cancelled";
export type BusinessActionType =
  | "internal_task"
  | "external_message"
  | "crm_update"
  | "publish_content"
  | "financial_transaction"
  | "research"
  | "creative_generation"
  | "integration_setup";
export type BusinessApprovalStatus =
  "not_required" | "needs_connection" | "pending" | "approved" | "rejected" | "executed" | "failed";
export type BusinessConnectionStatus =
  "requested" | "connected" | "degraded" | "failed" | "revoked";

export type BusinessConnectorKey =
  | "google_workspace"
  | "shopify"
  | "stripe"
  | "hubspot"
  | "gohighlevel"
  | "slack"
  | "quickbooks"
  | "xero"
  | "clickup"
  | "meta"
  | "mailchimp"
  | "apify"
  | "fal_ai"
  | "ltx_studio"
  | "framer";

export interface BusinessConnectorDefinition {
  key: BusinessConnectorKey;
  name: string;
  category: string;
  description: string;
}

export const BUSINESS_CONNECTORS: readonly BusinessConnectorDefinition[] = [
  {
    key: "google_workspace",
    name: "Google Workspace",
    category: "Communication",
    description: "Email, calendar and documents.",
  },
  {
    key: "slack",
    name: "Slack",
    category: "Communication",
    description: "Internal team communication.",
  },
  {
    key: "hubspot",
    name: "HubSpot",
    category: "Sales",
    description: "Contacts, deals and sales pipeline.",
  },
  {
    key: "gohighlevel",
    name: "GoHighLevel",
    category: "Sales",
    description: "CRM, leads and customer journeys.",
  },
  {
    key: "shopify",
    name: "Shopify",
    category: "Commerce",
    description: "Products, orders and store performance.",
  },
  {
    key: "stripe",
    name: "Stripe",
    category: "Finance",
    description: "Payments, subscriptions and billing records.",
  },
  {
    key: "quickbooks",
    name: "QuickBooks",
    category: "Finance",
    description: "Accounting and financial reporting.",
  },
  {
    key: "xero",
    name: "Xero",
    category: "Finance",
    description: "Accounting, cash flow and reconciliation.",
  },
  {
    key: "clickup",
    name: "ClickUp",
    category: "Operations",
    description: "Projects, tasks and team delivery.",
  },
  {
    key: "meta",
    name: "Meta",
    category: "Marketing",
    description: "Facebook and Instagram business publishing and insights.",
  },
  {
    key: "mailchimp",
    name: "Mailchimp",
    category: "Marketing",
    description: "Email marketing and audience engagement.",
  },
  {
    key: "apify",
    name: "Apify",
    category: "Trinity AI",
    description: "Approved public-market research workflows.",
  },
  {
    key: "fal_ai",
    name: "FAL",
    category: "Trinity AI",
    description: "Image generation and visual production.",
  },
  {
    key: "ltx_studio",
    name: "LTX Studio",
    category: "Trinity AI",
    description: "Cinematic video production.",
  },
  {
    key: "framer",
    name: "Framer",
    category: "Trinity AI",
    description: "Website content and publishing handoffs.",
  },
];

export interface CustomerBusinessProfile {
  id: string;
  businessName: string;
  websiteUrl: string;
  industry: string;
  description: string;
  targetCustomer: string;
  primaryGoal: string;
  companySize: string;
  currency: string;
  timezone: string;
  onboardingCompleted: boolean;
  updatedAt: string;
}

export interface CustomerBusinessGoal {
  id: string;
  title: string;
  description: string;
  metric: string;
  targetValue: number | null;
  currentValue: number | null;
  dueDate: string | null;
  priority: BusinessPriority;
  status: "active" | "paused" | "completed";
  createdAt: string;
}

export interface CustomerBusinessTask {
  id: string;
  title: string;
  description: string;
  department: BusinessDepartment;
  priority: BusinessPriority;
  status: BusinessTaskStatus;
  actionType: BusinessActionType;
  capabilityId: string | null;
  connectorKey: BusinessConnectorKey | null;
  approvalStatus: BusinessApprovalStatus;
  blockedReason: string | null;
  dueAt: string | null;
  createdAt: string;
}

export interface CustomerBusinessApproval {
  id: string;
  taskId: string;
  title: string;
  summary: string;
  actionType: BusinessActionType;
  connectorKey: BusinessConnectorKey | null;
  status: Exclude<BusinessApprovalStatus, "not_required">;
  executionStatus: string;
  createdAt: string;
}

export interface CustomerBusinessConnection {
  providerKey: BusinessConnectorKey;
  status: BusinessConnectionStatus;
  externalAccountName: string | null;
  lastSyncedAt: string | null;
  lastError: string | null;
  requestedAt: string | null;
}

export interface CustomerBusinessActivity {
  id: string;
  eventType: string;
  title: string;
  summary: string;
  createdAt: string;
}

export interface CustomerBusinessMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
}

export interface CustomerBusinessSummary {
  openTasks: number;
  activeGoals: number;
  pendingApprovals: number;
  connectedApps: number;
  requestedConnections: number;
}

export interface CustomerBusinessWorkspaceData {
  setupRequired: boolean;
  profile: CustomerBusinessProfile | null;
  goals: CustomerBusinessGoal[];
  tasks: CustomerBusinessTask[];
  approvals: CustomerBusinessApproval[];
  activity: CustomerBusinessActivity[];
  connections: CustomerBusinessConnection[];
  conversationId: string | null;
  messages: CustomerBusinessMessage[];
  summary: CustomerBusinessSummary;
}

export interface CustomerBusinessProfileInput {
  businessName: string;
  websiteUrl: string;
  industry: string;
  description: string;
  targetCustomer: string;
  primaryGoal: string;
  companySize: string;
  currency: string;
  timezone: string;
}

export interface CustomerBusinessGoalInput {
  title: string;
  description: string;
  metric: string;
  targetValue?: number;
  dueDate?: string;
  priority: BusinessPriority;
}

export interface BusinessActionPolicy {
  requiresApproval: boolean;
  taskStatus: BusinessTaskStatus;
  approvalStatus: BusinessApprovalStatus;
  connectorKey: BusinessConnectorKey | null;
  blockedReason: string | null;
}

export function getConnectorForAction(actionType: BusinessActionType): BusinessConnectorKey | null {
  switch (actionType) {
    case "external_message":
      return "google_workspace";
    case "crm_update":
      return "gohighlevel";
    case "publish_content":
      return "meta";
    case "financial_transaction":
      return "stripe";
    case "research":
      return "apify";
    case "creative_generation":
      return "fal_ai";
    case "internal_task":
    case "integration_setup":
      return null;
  }
}

export function deriveBusinessActionPolicy(
  actionType: BusinessActionType,
  connectorConnected: boolean,
  connectorOverride: BusinessConnectorKey | null = null,
): BusinessActionPolicy {
  const connectorKey = connectorOverride ?? getConnectorForAction(actionType);
  if (actionType === "internal_task" || actionType === "integration_setup") {
    return {
      requiresApproval: false,
      taskStatus: "open",
      approvalStatus: "not_required",
      connectorKey: null,
      blockedReason: null,
    };
  }
  return {
    requiresApproval: true,
    taskStatus: connectorConnected ? "awaiting_approval" : "blocked",
    approvalStatus: connectorConnected ? "pending" : "needs_connection",
    connectorKey,
    blockedReason: connectorConnected
      ? null
      : `Connect ${connectorKey ?? "the required service"} before Trinity can prepare this action for approval.`,
  };
}

export function getConnectorForCapability(
  capabilityId: string | null,
): BusinessConnectorKey | null {
  switch (capabilityId) {
    case "gmail_inbox":
      return "google_workspace";
    case "ghl_crm":
      return "gohighlevel";
    case "stripe_billing":
      return "stripe";
    case "apify_research":
      return "apify";
    case "fal_image":
      return "fal_ai";
    case "ltx_video":
      return "ltx_studio";
    case "framer_web":
      return "framer";
    default:
      return null;
  }
}

export function getActionTypeForCapability(
  capabilityId: string | null,
  fallback: BusinessActionType,
): BusinessActionType {
  switch (capabilityId) {
    case "gmail_inbox":
      return "external_message";
    case "ghl_crm":
      return "crm_update";
    case "stripe_billing":
      return "financial_transaction";
    case "apify_research":
      return "research";
    case "fal_image":
    case "ltx_video":
      return "creative_generation";
    case "framer_web":
      return "publish_content";
    case "n8n_workflows":
      return "integration_setup";
    case "deterministic_engine":
    case "neokens_inference":
      return "internal_task";
    default:
      return fallback;
  }
}

export function getDefaultCapabilityForAction(actionType: BusinessActionType): string | null {
  switch (actionType) {
    case "internal_task":
      return "deterministic_engine";
    case "crm_update":
      return "ghl_crm";
    case "financial_transaction":
      return "stripe_billing";
    case "research":
      return "apify_research";
    case "creative_generation":
      return "fal_image";
    case "external_message":
    case "publish_content":
    case "integration_setup":
      return null;
  }
}

export function getAgentForDepartment(department: BusinessDepartment): string {
  switch (department) {
    case "strategy":
      return "ceo_agent";
    case "sales":
      return "sales_agent";
    case "marketing":
      return "marketing_agent";
    case "customer_success":
      return "customer_success_agent";
    case "finance":
      return "finance_agent";
    case "research":
      return "research_agent";
    case "operations":
      return "operations_agent";
  }
}
