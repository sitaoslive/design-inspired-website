// Pure state machines for Trinity Studio Console. Zero I/O, zero service/route imports.

export type ProspectStatus =
  | "new"
  | "qualified"
  | "disqualified"
  | "demo_queued"
  | "demo_ready"
  | "contacted"
  | "replied"
  | "proposal_sent"
  | "won"
  | "lost"
  | "do_not_contact";

const PROSPECT_STATUS_LIST: readonly ProspectStatus[] = [
  "new",
  "qualified",
  "disqualified",
  "demo_queued",
  "demo_ready",
  "contacted",
  "replied",
  "proposal_sent",
  "won",
  "lost",
  "do_not_contact",
];

export function parseProspectStatus(val: unknown, fallback: ProspectStatus = "new"): ProspectStatus {
  if (typeof val === "string") {
    for (const s of PROSPECT_STATUS_LIST) {
      if (s === val) return s;
    }
  }
  return fallback;
}

export type LostReason =
  | "no_reply"
  | "not_interested"
  | "timing"
  | "budget"
  | "competitor"
  | "other";

export type DemoStatus =
  | "queued"
  | "generating"
  | "ready"
  | "approved"
  | "rejected"
  | "failed";

export type MessageStatus =
  | "draft"
  | "approved"
  | "sending"
  | "sent"
  | "failed"
  | "cancelled";

export type ProjectStatus =
  | "onboarding"
  | "in_production"
  | "in_review"
  | "revision"
  | "delivered"
  | "closed";

export type DealStage = "proposal_sent" | "checkout_sent" | "won" | "lost";

export class InvalidTransition extends Error {
  readonly from: string;
  readonly to: string;

  constructor(from: string, to: string) {
    super(`invalid_transition:${from}->${to}`);
    this.name = "InvalidTransition";
    this.from = from;
    this.to = to;
  }
}

const PROSPECT_MOVES: Record<ProspectStatus, readonly ProspectStatus[]> = {
  new: ["qualified", "disqualified", "do_not_contact"],
  qualified: ["demo_queued", "disqualified", "do_not_contact"],
  disqualified: ["do_not_contact"],
  demo_queued: ["demo_ready", "qualified", "do_not_contact"],
  demo_ready: ["contacted", "qualified", "do_not_contact"],
  contacted: ["replied", "lost", "do_not_contact"],
  replied: ["proposal_sent", "lost", "do_not_contact"],
  proposal_sent: ["won", "lost", "do_not_contact"],
  won: ["do_not_contact"],
  lost: ["qualified", "do_not_contact"],
  do_not_contact: [],
};

const DEMO_MOVES: Record<DemoStatus, readonly DemoStatus[]> = {
  queued: ["generating", "failed"],
  generating: ["ready", "failed"],
  ready: ["approved", "rejected"],
  approved: [],
  rejected: [],
  failed: ["queued"],
};

const MESSAGE_MOVES: Record<MessageStatus, readonly MessageStatus[]> = {
  draft: ["approved", "cancelled"],
  approved: ["sending", "cancelled", "failed"],
  sending: ["sent", "failed"],
  sent: [],
  failed: ["sending", "cancelled"],
  cancelled: [],
};

const PROJECT_MOVES: Record<ProjectStatus, readonly ProjectStatus[]> = {
  onboarding: ["in_production"],
  in_production: ["in_review"],
  in_review: ["delivered", "revision"],
  revision: ["in_production"],
  delivered: ["closed", "revision"],
  closed: [],
};

const DEAL_MOVES: Record<DealStage, readonly DealStage[]> = {
  proposal_sent: ["checkout_sent", "won", "lost"],
  checkout_sent: ["won", "lost"],
  won: [],
  lost: [],
};

const SIXTY_DAYS_MS = 60 * 24 * 60 * 60 * 1000;

export function moveProspect(
  from: ProspectStatus,
  to: ProspectStatus,
  ctx: { lostReason?: LostReason; lostAt?: Date; now: Date },
): ProspectStatus {
  // Same-state moves are no-ops so replayed webhooks succeed silently.
  if (from === to) return from;
  if (!PROSPECT_MOVES[from].includes(to)) {
    throw new InvalidTransition(from, to);
  }
  if (to === "lost" && !ctx.lostReason) {
    throw new Error("lost_reason_required");
  }
  if (from === "lost" && to === "qualified") {
    // Win-back only for timing losses, and only after 60 days.
    if (
      ctx.lostReason !== "timing" ||
      !ctx.lostAt ||
      ctx.now.getTime() - ctx.lostAt.getTime() < SIXTY_DAYS_MS
    ) {
      throw new Error("winback_not_eligible");
    }
  }
  return to;
}

export function moveDemo(from: DemoStatus, to: DemoStatus): DemoStatus {
  if (from === to) return from;
  if (!DEMO_MOVES[from].includes(to)) {
    throw new InvalidTransition(from, to);
  }
  return to;
}

export function moveMessage(
  from: MessageStatus,
  to: MessageStatus,
  ctx?: { footerIncluded?: boolean; approvedBy?: string | null },
): MessageStatus {
  if (from === to) return from;
  if (!MESSAGE_MOVES[from].includes(to)) {
    throw new InvalidTransition(from, to);
  }
  if (to === "approved" || to === "sending" || to === "sent") {
    if (!ctx?.footerIncluded) {
      throw new Error("legal_footer_required");
    }
    if (!ctx.approvedBy) {
      throw new Error("human_approval_required");
    }
  }
  return to;
}

export function moveProject(from: ProjectStatus, to: ProjectStatus): ProjectStatus {
  if (from === to) return from;
  if (!PROJECT_MOVES[from].includes(to)) {
    throw new InvalidTransition(from, to);
  }
  return to;
}

export function moveDeal(
  from: DealStage,
  to: DealStage,
  ctx?: { lostReason?: string | null },
): DealStage {
  if (from === to) return from;
  if (!DEAL_MOVES[from].includes(to)) {
    throw new InvalidTransition(from, to);
  }
  if (to === "lost" && !ctx?.lostReason) {
    throw new Error("lost_reason_required");
  }
  return to;
}
