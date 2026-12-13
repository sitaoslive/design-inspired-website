// Server-only adapters for Apify, fal.ai, LTX Studio, Gmail, and Framer.
// Each adapter checks its required environment credentials and uses standard fetch.

export interface AdapterHealth {
  provider: "apify" | "fal_ai" | "ltx_studio" | "gmail" | "framer" | "ghl" | "n8n" | "stripe" | "telegram";
  configured: boolean;
  missingEnv: string[];
}

export function getIntegrationsHealth(): AdapterHealth[] {
  const checks: Array<{
    provider: AdapterHealth["provider"];
    keys: string[];
  }> = [
    { provider: "stripe", keys: ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"] },
    { provider: "ghl", keys: ["GHL_API_KEY", "GHL_LOCATION_ID", "GHL_WEBHOOK_SECRET"] },
    { provider: "n8n", keys: ["N8N_BASE_URL", "N8N_HMAC_SECRET"] },
    { provider: "apify", keys: ["APIFY_API_TOKEN"] },
    { provider: "fal_ai", keys: ["FAL_KEY"] },
    { provider: "ltx_studio", keys: ["LTX_STUDIO_API_KEY"] },
    { provider: "gmail", keys: ["GMAIL_ACCESS_TOKEN"] },
    { provider: "framer", keys: ["FRAMER_WEBHOOK_URL"] },
    { provider: "telegram", keys: ["ALERT_TELEGRAM_BOT_TOKEN", "ALERT_TELEGRAM_CHAT_ID"] },
  ];

  return checks.map((c) => {
    const missingEnv = c.keys.filter((k) => !process.env[k]);
    return {
      provider: c.provider,
      configured: missingEnv.length === 0,
      missingEnv,
    };
  });
}

export async function runApifyActor(actorId: string, input: Record<string, unknown>): Promise<unknown> {
  const token = process.env["APIFY_API_TOKEN"];
  if (!token) throw new Error("Missing APIFY_API_TOKEN");

  const res = await fetch(
    `https://api.apify.com/v2/acts/${encodeURIComponent(actorId)}/runs?token=${encodeURIComponent(token)}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    },
  );
  if (!res.ok) throw new Error(`apify_http_${res.status}`);
  return res.json();
}

export async function runFalModel(modelId: string, input: Record<string, unknown>): Promise<unknown> {
  const key = process.env["FAL_KEY"];
  if (!key) throw new Error("Missing FAL_KEY");

  const res = await fetch(`https://queue.fal.run/${modelId}`, {
    method: "POST",
    headers: {
      Authorization: `Key ${key}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error(`fal_http_${res.status}`);
  return res.json();
}

export async function runLtxStudioRender(input: Record<string, unknown>): Promise<unknown> {
  const key = process.env["LTX_STUDIO_API_KEY"];
  const endpoint = process.env["LTX_STUDIO_ENDPOINT"] || "https://api.ltx.studio/v1/generations";
  if (!key) throw new Error("Missing LTX_STUDIO_API_KEY");

  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error(`ltx_http_${res.status}`);
  return res.json();
}

export async function notifyFramerCms(payload: Record<string, unknown>): Promise<{ ok: boolean }> {
  const url = process.env["FRAMER_WEBHOOK_URL"];
  if (!url) throw new Error("Missing FRAMER_WEBHOOK_URL");

  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`framer_http_${res.status}`);
  return { ok: true };
}
