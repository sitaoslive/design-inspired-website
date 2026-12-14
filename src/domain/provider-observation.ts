function obj(v: unknown): Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v))
    : {};
}
export function readProviderRequestId(v: unknown): string | null {
  const r = obj(v);
  const id = r["request_id"] ?? r["generation_id"] ?? r["id"];
  return typeof id === "string" && /^[A-Za-z0-9_.:-]{1,200}$/.test(id) ? id : null;
}
function safeUrl(v: unknown): string | null {
  if (typeof v !== "string" || v.length > 4000) return null;
  try {
    const url = new URL(v);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}
export function normalizeProviderObservation(status: unknown, result?: unknown) {
  const raw = obj(status);
  const r = obj(result ?? status);
  const providerStatus =
    typeof raw["status"] === "string" ? raw["status"].slice(0, 100).toUpperCase() : "UNKNOWN";
  const image = Array.isArray(r["images"]) ? obj(r["images"][0]) : {};
  const url = safeUrl(r["video_url"] ?? image["url"]);
  const state = ["FAILED", "ERROR", "CANCELLED", "CANCELED"].includes(providerStatus)
    ? "provider_failed"
    : ["COMPLETED", "SUCCEEDED", "READY"].includes(providerStatus) && url
      ? "result_available"
      : ["IN_PROGRESS", "IN_QUEUE", "PROCESSING", "QUEUED", "PENDING", "RUNNING"].includes(
            providerStatus,
          )
        ? "pending"
        : "unknown";
  return { state, providerStatus, resultUrl: state === "result_available" ? url : null };
}
