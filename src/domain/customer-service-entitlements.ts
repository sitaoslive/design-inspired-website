import type { CustomerEntitlement } from "./entitlements";

export const customerServiceKeys = [
  "cinema_studio",
  "image_studio",
  "website_studio",
  "campaign_studio",
  "social_studio",
  "sound_lab",
  "studio_3d",
  "creative_director",
] as const;

export type CustomerServiceKey = (typeof customerServiceKeys)[number];

const studioServiceKeyMap: Record<string, CustomerServiceKey> = {
  "Cinema Studio": "cinema_studio",
  "Image Studio": "image_studio",
  "Website Studio": "website_studio",
  "Campaign Studio": "campaign_studio",
  "Social Studio": "social_studio",
  "Sound Lab": "sound_lab",
  "3D Studio": "studio_3d",
  "AI Creative Director": "creative_director",
  "Creative Director": "creative_director",
};

export function serviceKeyForStudio(studio: string): CustomerServiceKey | null {
  return studioServiceKeyMap[studio] ?? null;
}

export interface ContractedServiceGrant {
  id: string;
  serviceKey: string;
  allowanceUnits: number;
  usedUnits: number;
  remainingUnits: number;
  periodUnit: "monthly" | "lifetime";
  expiresAt: string | null;
  reason: string;
}

export type StudioAccessDecision =
  | { allowed: true; source: "plan" }
  | { allowed: true; source: "contract"; grant: ContractedServiceGrant }
  | { allowed: false; source: "none" };

export function resolveStudioAccess(
  entitlement: CustomerEntitlement,
  grants: readonly ContractedServiceGrant[],
  studio: string,
  now = Date.now(),
): StudioAccessDecision {
  if (entitlement.deliveryModel !== "managed" && entitlement.allowedStudios.includes(studio))
    return { allowed: true, source: "plan" };

  const key = serviceKeyForStudio(studio);
  if (!key) return { allowed: false, source: "none" };
  const grant = grants.find(
    (candidate) =>
      candidate.serviceKey === key &&
      candidate.remainingUnits > 0 &&
      (!candidate.expiresAt || Date.parse(candidate.expiresAt) > now),
  );
  return grant ? { allowed: true, source: "contract", grant } : { allowed: false, source: "none" };
}

export function hasActiveStudioGrant(
  grants: readonly ContractedServiceGrant[],
  studio: string,
  now = Date.now(),
): boolean {
  const key = serviceKeyForStudio(studio);
  return (
    !!key &&
    grants.some(
      (grant) =>
        grant.serviceKey === key && (!grant.expiresAt || Date.parse(grant.expiresAt) > now),
    )
  );
}
