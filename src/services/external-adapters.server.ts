// Server-only adapters for Apify, fal.ai, LTX Studio, Gmail, Framer, and integration health.
// Each adapter checks its required environment credentials, enforces timeouts, and uses standard fetch.
import { encodeBase64 } from "@/lib/base64.server";

import { getNeokensConfig } from "./neokens.server";
import { sanitizeUntrustedScrapedText } from "./research.server";

export interface AdapterHealth {
  provider:
    | "neokens"
    | "apify"
    | "fal_ai"
    | "ltx_studio"
    | "gmail"
    | "framer"
    | "ghl"
    | "n8n"
    | "stripe"
    | "telegram";
  configured: boolean;
  missingEnv: string[];
}

export function getIntegrationsHealth(): AdapterHealth[] {
  const neokens = getNeokensConfig();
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

  return [
    {
      provider: "neokens",
      configured: neokens.configured,
      missingEnv: neokens.configured ? [] : ["NEOKENS_API_KEY"],
    },
    ...checks.map((c) => {
      const missingEnv = c.keys.filter((k) => !process.env[k]);
      return {
        provider: c.provider,
        configured: missingEnv.length === 0,
        missingEnv,
      };
    }),
  ];
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 15_000,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function runApifyActor(
  actorId: string,
  input: Record<string, unknown>,
): Promise<unknown> {
  const token = process.env["APIFY_API_TOKEN"];
  if (!token) throw new Error("Missing APIFY_API_TOKEN");

  const res = await fetchWithTimeout(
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

export async function getApifyRunStatus(runId: string): Promise<unknown> {
  const token = process.env["APIFY_API_TOKEN"];
  if (!token) throw new Error("Missing APIFY_API_TOKEN");

  const res = await fetchWithTimeout(
    `https://api.apify.com/v2/actor-runs/${encodeURIComponent(runId)}?token=${encodeURIComponent(token)}`,
    { method: "GET" },
  );
  if (!res.ok) throw new Error(`apify_status_http_${res.status}`);
  return res.json();
}

export async function getApifyDatasetItems(
  datasetId: string,
  opts?: { limit?: number; offset?: number },
): Promise<unknown[]> {
  const token = process.env["APIFY_API_TOKEN"];
  if (!token) throw new Error("Missing APIFY_API_TOKEN");

  const limit = Math.min(Math.max(opts?.limit ?? 50, 1), 500);
  const offset = Math.max(opts?.offset ?? 0, 0);
  const res = await fetchWithTimeout(
    `https://api.apify.com/v2/datasets/${encodeURIComponent(datasetId)}/items?token=${encodeURIComponent(token)}&limit=${limit}&offset=${offset}`,
    { method: "GET" },
  );
  if (!res.ok) throw new Error(`apify_dataset_http_${res.status}`);
  const data: unknown = await res.json();
  return Array.isArray(data) ? data : [];
}

export async function runFalModel(
  modelId: string,
  input: Record<string, unknown>,
): Promise<unknown> {
  const key = process.env["FAL_KEY"];
  if (!key) throw new Error("Missing FAL_KEY");

  const res = await fetchWithTimeout(`https://queue.fal.run/${modelId}`, {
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

export function falQueueApp(modelId: string) {
  const parts = modelId.split("/");
  if (
    parts.length < 2 ||
    parts.some((p) => !/^[a-zA-Z0-9_.-]+$/.test(p) || p === "." || p === "..")
  )
    throw new Error("Invalid Fal model identifier");
  return parts.slice(0, 2).join("/");
}

export async function getFalRequestStatus(modelId: string, requestId: string): Promise<unknown> {
  const key = process.env["FAL_KEY"];
  if (!key) throw new Error("Missing FAL_KEY");

  const res = await fetchWithTimeout(
    `https://queue.fal.run/${falQueueApp(modelId)}/requests/${encodeURIComponent(requestId)}/status`,
    {
      method: "GET",
      headers: { Authorization: `Key ${key}` },
    },
  );
  if (!res.ok) throw new Error(`fal_status_http_${res.status}`);
  return res.json();
}

export async function getFalRequestResult(modelId: string, requestId: string): Promise<unknown> {
  const key = process.env["FAL_KEY"];
  if (!key) throw new Error("Missing FAL_KEY");

  const res = await fetchWithTimeout(
    `https://queue.fal.run/${falQueueApp(modelId)}/requests/${encodeURIComponent(requestId)}`,
    {
      method: "GET",
      headers: { Authorization: `Key ${key}` },
    },
  );
  if (!res.ok) throw new Error(`fal_result_http_${res.status}`);
  return res.json();
}

export async function runLtxStudioRender(input: Record<string, unknown>): Promise<unknown> {
  const key = process.env["LTX_STUDIO_API_KEY"];
  const endpoint = process.env["LTX_STUDIO_ENDPOINT"] || "https://api.ltx.studio/v1/generations";
  if (!key) throw new Error("Missing LTX_STUDIO_API_KEY");

  const res = await fetchWithTimeout(endpoint, {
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

export async function getLtxGenerationStatus(generationId: string): Promise<unknown> {
  const key = process.env["LTX_STUDIO_API_KEY"];
  const endpoint = process.env["LTX_STUDIO_ENDPOINT"] || "https://api.ltx.studio/v1/generations";
  if (!key) throw new Error("Missing LTX_STUDIO_API_KEY");

  const res = await fetchWithTimeout(`${endpoint}/${encodeURIComponent(generationId)}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${key}` },
  });
  if (!res.ok) throw new Error(`ltx_status_http_${res.status}`);
  return res.json();
}

export async function notifyFramerCms(payload: Record<string, unknown>): Promise<{ ok: boolean }> {
  const url = process.env["FRAMER_WEBHOOK_URL"];
  if (!url) throw new Error("Missing FRAMER_WEBHOOK_URL");

  const res = await fetchWithTimeout(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`framer_http_${res.status}`);
  return { ok: true };
}

export interface GmailThreadSummary {
  id: string;
  snippet: string;
}

export async function listGmailThreads(
  query = "in:inbox",
  maxResults = 10,
): Promise<{ threads: GmailThreadSummary[] }> {
  const token = process.env["GMAIL_ACCESS_TOKEN"];
  if (!token) throw new Error("Missing GMAIL_ACCESS_TOKEN");

  const capped = Math.min(Math.max(maxResults, 1), 25);
  const res = await fetchWithTimeout(
    `https://gmail.googleapis.com/gmail/v1/users/me/threads?q=${encodeURIComponent(query)}&maxResults=${capped}`,
    {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
    },
  );
  if (!res.ok) throw new Error(`gmail_http_${res.status}`);

  const json: unknown = await res.json();
  const rawList =
    typeof json === "object" && json !== null && "threads" in json && Array.isArray(json.threads)
      ? json.threads
      : [];

  const threads: GmailThreadSummary[] = [];
  for (const item of rawList) {
    if (typeof item === "object" && item !== null && "id" in item && typeof item.id === "string") {
      const snippet =
        "snippet" in item && typeof item.snippet === "string"
          ? sanitizeUntrustedScrapedText(item.snippet)
          : "";
      threads.push({ id: item.id, snippet });
    }
  }
  return { threads };
}

function hasHeaderControlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 32 || code === 127) return true;
  }
  return false;
}

export function assertSafeGmailDraftHeaders(to: string, subject: string): void {
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(to)) {
    throw new Error("Invalid Gmail draft recipient");
  }
  if (hasHeaderControlCharacters(subject)) {
    throw new Error("Gmail draft subject contains invalid header characters");
  }
}

export async function createGmailDraft(params: {
  to: string;
  subject: string;
  body: string;
}): Promise<{ id: string }> {
  assertSafeGmailDraftHeaders(params.to, params.subject);
  const token = process.env["GMAIL_ACCESS_TOKEN"];
  if (!token) throw new Error("Missing GMAIL_ACCESS_TOKEN");

  const rawMime = [
    `To: ${params.to}`,
    `Subject: ${params.subject}`,
    "Content-Type: text/plain; charset=utf-8",
    "",
    params.body,
  ].join("\r\n");
  const encoded = encodeBase64(new TextEncoder().encode(rawMime))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");

  const res = await fetchWithTimeout("https://gmail.googleapis.com/gmail/v1/users/me/drafts", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ message: { raw: encoded } }),
  });
  if (!res.ok) throw new Error(`gmail_draft_http_${res.status}`);

  const json: unknown = await res.json();
  const id =
    typeof json === "object" && json !== null && "id" in json && typeof json.id === "string"
      ? json.id.trim()
      : "";
  if (!id) throw new Error("gmail_draft_response_invalid");
  return { id };
}
