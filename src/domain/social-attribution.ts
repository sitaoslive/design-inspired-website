import { z } from "zod";

export const campaignIdSchema = z.string().uuid();
export function campaignContactUrl(base: string, id: string) {
  const url = new URL("/contact", base);
  url.searchParams.set("utm_source", "social");
  url.searchParams.set("utm_medium", "organic");
  url.searchParams.set("utm_content", campaignIdSchema.parse(id));
  return url.href;
}

export type CampaignInquiry = { campaignId: string; email: string; createdAt: string };
export type CampaignPayment = {
  id: string;
  email: string;
  paidAt: string;
  amountCents: number;
  refundCents: number;
};

export function attributeCampaignRevenue(
  inquiries: CampaignInquiry[],
  payments: CampaignPayment[],
) {
  const totals = new Map<
    string,
    { campaignId: string; attributedPaymentCount: number; netCents: number }
  >();
  const seen = new Set<string>();
  let unmatched = 0;
  let ambiguous = 0;
  for (const p of payments) {
    if (seen.has(p.id)) continue;
    seen.add(p.id);
    const age = Date.parse(p.paidAt);
    const matches = new Set(
      inquiries
        .filter(
          (i) =>
            i.email.trim().toLowerCase() === p.email.trim().toLowerCase() &&
            Date.parse(i.createdAt) <= age &&
            age - Date.parse(i.createdAt) <= 30 * 86400000,
        )
        .map((i) => i.campaignId),
    );
    if (matches.size !== 1) {
      if (matches.size > 1) ambiguous++;
      else unmatched++;
      continue;
    }
    const campaignId = [...matches][0]!;
    const row = totals.get(campaignId) ?? { campaignId, attributedPaymentCount: 0, netCents: 0 };
    row.netCents += Math.max(0, p.amountCents - p.refundCents);
    row.attributedPaymentCount++;
    totals.set(campaignId, row);
  }
  return {
    campaigns: [...totals.values()],
    unmatched,
    ambiguous,
    method: "unique contact-email match, 30-day lookback; not causal attribution",
  };
}
