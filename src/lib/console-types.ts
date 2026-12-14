import type {
  DealStage,
  DemoStatus,
  LostReason,
  MessageStatus,
  ProjectStatus,
  ProspectStatus,
} from "@/domain/transitions";

export interface WorkspaceRow {
  id: string;
  name: string;
  daily_send_cap: number;
  daily_demo_quota: number;
  timezone: string;
  created_at: string;
}

export interface OfferRow {
  code: string;
  name: string;
  segment: "ecommerce" | "local_premium" | "launch_startup" | "any";
  price_usd_cents: number;
  estimated_internal_cost_cents?: number | null;
  billing: "one_time" | "monthly";
  delivery_business_days: number | null;
  revision_rounds: number;
  stripe_price_id: string | null;
  active: boolean;
}

export interface ContactChannelRow {
  id: string;
  workspace_id: string;
  prospect_id: string;
  kind: "email" | "contact_form" | "linkedin_company" | "instagram_business";
  value: string;
  source_url: string;
  created_at: string;
}

export interface QualificationScoreRow {
  prospect_id: string;
  workspace_id: string;
  pagespeed_mobile: number | null;
  design_score: number;
  opportunity_score: number;
  fit_score: number;
  total: number;
  rationale: string;
  model: string;
  scored_at: string;
}

export interface ProspectRow {
  id: string;
  workspace_id: string;
  company_name: string;
  website: string | null;
  domain: string;
  segment: "ecommerce" | "local_premium" | "launch_startup" | "agency" | "saas";
  source:
    | "google_places"
    | "meta_ad_library"
    | "kickstarter"
    | "indiegogo"
    | "product_hunt"
    | "manual"
    | "apify_research";
  source_url: string;
  country: string | null;
  city: string | null;
  rating: number | null;
  review_count: number | null;
  active_ads_count: number | null;
  launch_date: string | null;
  visible_opportunity: string | null;
  proposed_offer: string | null;
  estimated_value_usd_cents: number | null;
  decision_maker_name: string | null;
  decision_maker_source_url: string | null;
  status: ProspectStatus;
  lost_reason: LostReason | null;
  next_action: string | null;
  next_action_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface DemoRow {
  id: string;
  workspace_id: string;
  prospect_id: string;
  kind: "spec_ad" | "homepage_hero" | "brand_direction";
  status: DemoStatus;
  storage_path: string | null;
  label: string;
  generation_input: Record<string, unknown>;
  quality_score: number | null;
  cost_usd_cents: number;
  attempts: number;
  error: string | null;
  approved_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface MessageRow {
  id: string;
  workspace_id: string;
  prospect_id: string;
  channel_id: string;
  demo_id: string | null;
  sequence_id: string;
  sequence_step: number;
  subject: string | null;
  body: string;
  footer_included: boolean;
  status: MessageStatus;
  scheduled_for: string | null;
  approved_by: string | null;
  approved_at: string | null;
  sent_at: string | null;
  ghl_message_id: string | null;
  idempotency_key: string;
  error: string | null;
  created_at: string;
  updated_at: string;
}

export interface DealRow {
  id: string;
  workspace_id: string;
  prospect_id: string;
  offer_code: string;
  amount_usd_cents: number;
  credit_usd_cents: number;
  stage: DealStage;
  stripe_checkout_session_id: string | null;
  checkout_url: string | null;
  lost_reason: string | null;
  won_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProjectRow {
  id: string;
  workspace_id: string;
  client_id: string;
  deal_id: string | null;
  subscription_id: string | null;
  offer_code: string;
  status: ProjectStatus;
  due_on: string | null;
  revision_rounds_included: number;
  revision_rounds_used: number;
  portal_token_hash: string | null;
  portal_token_expires_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface DeliverableRow {
  id: string;
  workspace_id: string;
  project_id: string;
  title: string;
  storage_path: string;
  version: number;
  status: "in_review" | "approved" | "changes_requested";
  created_at: string;
}

export interface ConsoleEventRow {
  id: number;
  workspace_id: string;
  actor: string;
  entity: string;
  entity_id: string | null;
  type: string;
  payload: Record<string, unknown>;
  created_at: string;
}

export interface DailyMetricRow {
  workspace_id: string;
  day: string;
  demos_approved: number;
  messages_sent: number;
  replies: number;
  deals_won: number;
  revenue_usd_cents: number;
}

export interface CompanyBrainRow {
  id: string;
  workspace_id: string;
  category: "brand_dna" | "playbook" | "offer_insight" | "objection" | "win_loss" | "agent_note";
  title: string;
  content: string;
  tags: string[];
  created_at: string;
  updated_at: string;
}

export interface StudioGoalRow {
  id: string;
  workspace_id: string;
  title: string;
  metric: string;
  target_value: number;
  current_value: number;
  status: "active" | "achieved" | "paused" | "archived";
  owner_agent: "trinity_ceo" | "researcher" | "demo_director" | "closer" | "delivery_lead";
  deadline: string | null;
  created_at: string;
  updated_at: string;
}

export interface ConsoleHeaderSummary {
  workspaceId: string;
  workspaceName: string;
  demosApprovedToday: number;
  dailyDemoQuota: number;
  sendsToday: number;
  dailySendCap: number;
  repliesWaiting: number;
  setupRequired: boolean;
}
