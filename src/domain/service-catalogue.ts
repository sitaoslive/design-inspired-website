// Universal Service Catalogue, Delivery Models & Entitlement Rules (pure, zero I/O).

export type DeliveryModel = "self_service" | "managed" | "hybrid";

export interface ServiceCatalogueItem {
  code: string;
  name: string;
  category: "video" | "campaign" | "website" | "brand" | "retainer";
  deliveryModel: DeliveryModel;
  requiredCapabilities: readonly string[];
  priceUsdCents: number;
  estimatedInternalCostCents: number;
  creditAllowance: number;
  revisionRoundsIncluded: number;
}

export const UNIVERSAL_SERVICE_CATALOGUE: readonly ServiceCatalogueItem[] = [
  {
    code: "wow_reel",
    name: "WOW Reel (15s Commercial)",
    category: "video",
    deliveryModel: "managed",
    requiredCapabilities: ["neokens_inference", "ltx_video", "fal_image"],
    priceUsdCents: 49700,
    estimatedInternalCostCents: 2400,
    creditAllowance: 50,
    revisionRoundsIncluded: 1,
  },
  {
    code: "campaign_pack",
    name: "Full Launch Campaign Pack",
    category: "campaign",
    deliveryModel: "hybrid",
    requiredCapabilities: ["neokens_inference", "ltx_video", "fal_image", "framer_web"],
    priceUsdCents: 249700,
    estimatedInternalCostCents: 8500,
    creditAllowance: 200,
    revisionRoundsIncluded: 2,
  },
  {
    code: "website_sprint",
    name: "Framer Conversion Website",
    category: "website",
    deliveryModel: "hybrid",
    requiredCapabilities: ["neokens_inference", "framer_web", "fal_image"],
    priceUsdCents: 199700,
    estimatedInternalCostCents: 4500,
    creditAllowance: 100,
    revisionRoundsIncluded: 2,
  },
  {
    code: "retainer_monthly",
    name: "Monthly Creative Retainer",
    category: "retainer",
    deliveryModel: "managed",
    requiredCapabilities: ["neokens_inference", "ltx_video", "fal_image", "apify_research"],
    priceUsdCents: 350000,
    estimatedInternalCostCents: 14000,
    creditAllowance: 500,
    revisionRoundsIncluded: 3,
  },
];

export function calculateServiceMarginPct(item: ServiceCatalogueItem): number {
  if (item.priceUsdCents <= 0) return 0;
  return Math.round(
    ((item.priceUsdCents - item.estimatedInternalCostCents) / item.priceUsdCents) * 100,
  );
}

export function buildCustomerNotifications(input: {
  creditsBalance: number;
  hasBrandDna: boolean;
  projectCount: number;
}): Array<{
  id: string;
  level: "info" | "warning";
  message: string;
  actionLabel: string;
  to: string;
}> {
  const alerts: Array<{
    id: string;
    level: "info" | "warning";
    message: string;
    actionLabel: string;
    to: string;
  }> = [];

  if (input.creditsBalance <= 10) {
    alerts.push({
      id: "low_credits",
      level: "warning",
      message: `You have ${input.creditsBalance} generation credits remaining. Switch to Director or Studio for higher monthly capacity.`,
      actionLabel: "Compare Plans",
      to: "/pricing",
    });
  }
  if (!input.hasBrandDna) {
    alerts.push({
      id: "missing_dna",
      level: "info",
      message:
        "Complete your Trinity Brand DNA (or auto-fill from your website) so every studio adapts to your brand.",
      actionLabel: "Open Studios",
      to: "/studio",
    });
  }
  if (input.projectCount === 0) {
    alerts.push({
      id: "first_project",
      level: "info",
      message:
        "Create your first project or use the AI Project Planner to track progress across studios.",
      actionLabel: "AI Project Planner",
      to: "/start",
    });
  }
  return alerts;
}
