const STUDIO_CREDIT_COSTS: Record<string, number> = {
  "AI Creative Director": 1,
  "Creative Director": 1,
  "Campaign Studio": 2,
  "Social Studio": 1,
  "Website Studio": 2,
  "Image Studio": 3,
  "Cinema Studio": 5,
  "Sound Lab": 3,
  "3D Studio": 4,
};

export function getStudioCreditCost(studio: string): number {
  return STUDIO_CREDIT_COSTS[studio] ?? 2;
}
