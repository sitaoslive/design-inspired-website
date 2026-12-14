// Read-only probes on fixed provider endpoints. Never send, create checkout or start a paid job.
export const CHECKABLE_CONNECTIONS = ["stripe", "ghl", "apify"] as const;
export type CheckableConnection = (typeof CHECKABLE_CONNECTIONS)[number];

export async function checkGrowthConnection(provider: CheckableConnection, workspaceId: string) {
  const key =
    provider === "stripe"
      ? process.env["STRIPE_SECRET_KEY"]
      : provider === "ghl"
        ? process.env["GHL_API_KEY"]
        : process.env["APIFY_API_TOKEN"];
  if (!key?.trim()) return { ok: false, detail: "Add the server credential first." };
  if (
    provider === "ghl" &&
    (!process.env["GHL_LOCATION_ID"] || process.env["TRINITY_GHL_WORKSPACE_ID"] !== workspaceId)
  )
    return { ok: false, detail: "Assign the CRM location to this workspace first." };
  const url =
    provider === "stripe"
      ? "https://api.stripe.com/v1/prices?limit=1"
      : provider === "apify"
        ? "https://api.apify.com/v2/users/me"
        : "https://services.leadconnectorhq.com/locations/" +
          encodeURIComponent(process.env["GHL_LOCATION_ID"] ?? "");
  try {
    const response = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: "Bearer " + key.trim(),
        ...(provider === "ghl" ? { Version: "2021-07-28" } : {}),
      },
      redirect: "error",
      signal: AbortSignal.timeout(12000),
    });
    if (response.body) await response.body.cancel();
    if (response.ok)
      return {
        ok: true,
        detail:
          "Read access verified. Sending, checkout, webhooks and paid jobs still need separate tests.",
      };
    if (response.status === 401 || response.status === 403)
      return { ok: false, detail: "Provider rejected the credential or required read permission." };
    return { ok: false, detail: "Provider read check failed (HTTP " + response.status + ")." };
  } catch {
    return {
      ok: false,
      detail: "Connection unavailable. Check credentials, network and provider status.",
    };
  }
}
