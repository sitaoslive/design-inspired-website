// Customer Entitlement & Delivery Model Enforcement (pure, zero I/O).

import type { DeliveryModel } from "./service-catalogue";

export interface CustomerEntitlement {
  planSlug: string;
  deliveryModel: DeliveryModel;
  allowedStudios: readonly string[];
  allowManualQualitySelection: boolean;
}

const ALL_STUDIOS = [
  "Cinema Studio",
  "Image Studio",
  "Website Studio",
  "Campaign Studio",
  "Social Studio",
  "Sound Lab",
  "3D Studio",
  "AI Creative Director",
  "Creative Director",
] as const;

const SPARK_STUDIOS = [
  "Image Studio",
  "Social Studio",
  "Campaign Studio",
  "AI Creative Director",
  "Creative Director",
] as const;

export function resolvePlanEntitlement(planSlug: string | null | undefined): CustomerEntitlement {
  const slug = (planSlug ?? "spark").toLowerCase();
  if (slug === "studio") {
    return {
      planSlug: "studio",
      deliveryModel: "hybrid",
      allowedStudios: ALL_STUDIOS,
      allowManualQualitySelection: true,
    };
  }
  if (slug === "director") {
    return {
      planSlug: "director",
      deliveryModel: "self_service",
      allowedStudios: ALL_STUDIOS,
      allowManualQualitySelection: true,
    };
  }
  return {
    planSlug: "spark",
    deliveryModel: "self_service",
    allowedStudios: SPARK_STUDIOS,
    allowManualQualitySelection: false,
  };
}

export function assertStudioEntitlement(
  entitlement: CustomerEntitlement,
  studioName: string,
): { allowed: true } | { allowed: false; reason: string } {
  if (entitlement.deliveryModel === "managed") {
    return {
      allowed: false,
      reason:
        "Your workspace is configured for Managed Agency Delivery. Request production via your Client Portal.",
    };
  }
  if (!entitlement.allowedStudios.includes(studioName)) {
    return {
      allowed: false,
      reason: `${studioName} requires the Director or Studio plan. Upgrade your plan in Account to unlock it.`,
    };
  }
  return { allowed: true };
}
