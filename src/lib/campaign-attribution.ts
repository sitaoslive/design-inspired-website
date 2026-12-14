import { cleanAttribution } from "@/domain/inbound-attribution";

const KEY = "trinity:campaign:v1";
// Same-tab first-party campaign labels only. No visitor ID, fingerprint or
// cross-site tracking. Storage errors must never prevent a purchase or inquiry.
export function captureCampaignLabels() {
  if (typeof window === "undefined") return {};
  const current = cleanAttribution(Object.fromEntries(new URLSearchParams(window.location.search)));
  try {
    if (Object.keys(current).length) {
      sessionStorage.setItem(KEY, JSON.stringify(current));
      return current;
    }
    const saved: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? "{}");
    return saved !== null && typeof saved === "object" && !Array.isArray(saved)
      ? cleanAttribution(Object.fromEntries(Object.entries(saved)))
      : {};
  } catch {
    return current;
  }
}
