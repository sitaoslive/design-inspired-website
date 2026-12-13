// Pure daily quota planner for selecting top-scored qualified prospects.

export interface PlannerCandidate {
  id: string;
  totalScore: number;
  createdAt: string;
  status: string;
}

export interface PlannerInput {
  candidates: readonly PlannerCandidate[];
  dailyQuota: number;
  demosAlreadyPlannedToday: number;
  unmetFromYesterday: number;
}

/**
 * Computes how many demos to queue today: base quota plus at most one day's
 * unmet carry-over (capped at dailyQuota so volume never spikes uncontrollably),
 * minus demos already queued/approved today.
 */
export function computeRemainingQuota(input: Omit<PlannerInput, "candidates">): number {
  const carryOver = Math.min(Math.max(0, input.unmetFromYesterday), input.dailyQuota);
  const target = input.dailyQuota + carryOver;
  return Math.max(0, target - Math.max(0, input.demosAlreadyPlannedToday));
}

export function pickProspectsForDailyQuota(input: PlannerInput): PlannerCandidate[] {
  const slots = computeRemainingQuota(input);
  if (slots <= 0) return [];

  return input.candidates
    .filter((c) => c.status === "qualified" && c.totalScore >= 11)
    .toSorted((a, b) => {
      if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
      return a.createdAt.localeCompare(b.createdAt);
    })
    .slice(0, slots);
}
