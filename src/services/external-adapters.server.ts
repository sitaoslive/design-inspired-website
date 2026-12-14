// Server-only adapters for Apify, fal.ai, LTX, ElevenLabs, Gmail, Framer, and integration health.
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
    | "elevenlabs"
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
    { provider: "ltx_studio", keys: ["LTX_STUDIO_API_KEY", "LTX_STUDIO_ENDPOINT"] },
    { provider: "elevenlabs", keys: ["ELEVENLABS_API_KEY", "ELEVENLABS_VOICE_ID"] },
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
      const missingEnv = c.keys.filter((k) => !process.env[k]?.trim());
      if (
        c.provider === "ltx_studio" &&
        !ltxEndpointConfigured() &&
        !missingEnv.includes("LTX_STUDIO_ENDPOINT")
      ) {
        missingEnv.push("LTX_STUDIO_ENDPOINT");
      }
      if (
        c.provider === "elevenlabs" &&
        !validElevenLabsVoice(process.env["ELEVENLABS_VOICE_ID"]) &&
        !missingEnv.includes("ELEVENLABS_VOICE_ID")
      ) {
        missingEnv.push("ELEVENLABS_VOICE_ID");
      }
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

export async function getFalRequestStatus(modelId: string, requestId: string): Promise<unknown> {
  const key = process.env["FAL_KEY"];
  if (!key) throw new Error("Missing FAL_KEY");

  const res = await fetchWithTimeout(
    `https://queue.fal.run/${modelId}/requests/${encodeURIComponent(requestId)}/status`,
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
    `https://queue.fal.run/${modelId}/requests/${encodeURIComponent(requestId)}`,
    {
      method: "GET",
      headers: { Authorization: `Key ${key}` },
    },
  );
  if (!res.ok) throw new Error(`fal_result_http_${res.status}`);
  return res.json();
}

// LTX v2 async text-to-video. The retired v1 URL is not an acceptable destination for the key.
// https://docs.ltx.io/api-documentation/api-reference/async-video-generation/submit-text-to-video/
const LTX_TEXT_TO_VIDEO = "https://api.ltx.io/v2/text-to-video";
const LTX_RESOLUTIONS: Record<string, string> = {
  "16:9": "1920x1080",
  "9:16": "1080x1920",
  "1:1": "1080x1080",
  "3:2": "1620x1080",
  "2:3": "1080x1620",
};

function ltxEndpointConfigured(): boolean {
  return process.env["LTX_STUDIO_ENDPOINT"]?.trim().replace(/\/+$/, "") === LTX_TEXT_TO_VIDEO;
}

function requireLtxKey(): string {
  const key = process.env["LTX_STUDIO_API_KEY"]?.trim();
  if (!key) throw new Error("Missing LTX_STUDIO_API_KEY");
  if (!ltxEndpointConfigured())
    throw new Error("Set LTX_STUDIO_ENDPOINT to the official LTX v2 text-to-video endpoint");
  return key;
}

export async function runLtxStudioRender(input: Record<string, unknown>): Promise<unknown> {
  const key = requireLtxKey();
  const prompt = typeof input["prompt"] === "string" ? input["prompt"].trim() : "";
  if (!prompt || prompt.length > 5000) throw new Error("Invalid LTX prompt");
  const aspect = typeof input["aspect_ratio"] === "string" ? input["aspect_ratio"] : "16:9";
  if (!Object.hasOwn(LTX_RESOLUTIONS, aspect)) throw new Error("Unsupported LTX aspect ratio");
  const resolution = LTX_RESOLUTIONS[aspect];
  // A bounded preview default; never use automatic duration because the reserved cost is finite.
  const duration = input["duration"] ?? 8;
  if (duration !== 6 && duration !== 8 && duration !== 10)
    throw new Error("LTX previews support 6, 8 or 10 seconds");
  const idempotencyKey = input["idempotency_key"];
  if (
    idempotencyKey !== undefined &&
    (typeof idempotencyKey !== "string" || !/^[A-Za-z0-9_.:-]{1,200}$/.test(idempotencyKey))
  )
    throw new Error("Invalid LTX idempotency key");

  const res = await fetchWithTimeout(LTX_TEXT_TO_VIDEO, {
    method: "POST",
    redirect: "error",
    headers: {
      Authorization: `Bearer ${key}`,
      "content-type": "application/json",
      ...(typeof idempotencyKey === "string" ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    body: JSON.stringify({
      prompt,
      model: "ltx-2-5-fast",
      duration,
      resolution,
      fps: 24,
      generate_audio: true,
    }),
  });
  if (res.status !== 202) throw new Error(`ltx_submit_http_${res.status}`);
  return res.json();
}

export async function getLtxGenerationStatus(generationId: string): Promise<unknown> {
  const key = requireLtxKey();
  if (!/^[A-Za-z0-9_.:-]{1,200}$/.test(generationId)) throw new Error("Invalid LTX job ID");

  const res = await fetchWithTimeout(`${LTX_TEXT_TO_VIDEO}/${encodeURIComponent(generationId)}`, {
    method: "GET",
    redirect: "error",
    headers: { Authorization: `Bearer ${key}` },
  });
  if (!res.ok) throw new Error(`ltx_status_http_${res.status}`);
  const data: unknown = await res.json();
  if (typeof data !== "object" || data === null || !("status" in data))
    throw new Error("Invalid LTX job response");
  const result = "result" in data && typeof data.result === "object" ? data.result : null;
  const videoUrl =
    data.status === "completed" &&
    result &&
    "video_url" in result &&
    typeof result.video_url === "string"
      ? result.video_url
      : null;
  // Keep the existing Studio and NEXUS observation contract; never claim completion with an unsafe URL.
  let safeVideoUrl: string | null = null;
  if (videoUrl && videoUrl.length <= 4000) {
    try {
      const url = new URL(videoUrl);
      if (url.protocol === "https:" && !url.username && !url.password) safeVideoUrl = url.href;
    } catch {
      // Unusable result: the existing reconciliation UI will require manual review.
    }
  }
  return { status: data.status, video_url: safeVideoUrl };
}

function validElevenLabsVoice(voiceId: string | undefined): boolean {
  return /^[A-Za-z0-9_-]{1,100}$/.test(voiceId?.trim() ?? "");
}

/** Server-side speech generation; call only from an authorized, credit-reserved workflow. */
export async function generateElevenLabsSpeech(text: string): Promise<ArrayBuffer> {
  const key = process.env["ELEVENLABS_API_KEY"]?.trim();
  const voiceId = process.env["ELEVENLABS_VOICE_ID"]?.trim();
  if (!key || !voiceId || !validElevenLabsVoice(voiceId))
    throw new Error("ElevenLabs is not configured");
  const script = text.trim();
  if (!script || script.length > 1500) throw new Error("Invalid speech text");
  const response = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`,
    {
      method: "POST",
      redirect: "error",
      headers: { "xi-api-key": key, "content-type": "application/json", Accept: "audio/mpeg" },
      body: JSON.stringify({ text: script, model_id: "eleven_multilingual_v2" }),
      signal: AbortSignal.timeout(30_000),
    },
  );
  if (!response.ok) throw new Error(`elevenlabs_http_${response.status}`);
  if (!response.headers.get("content-type")?.toLowerCase().startsWith("audio/"))
    throw new Error("Invalid ElevenLabs audio response");
  const audio = await response.arrayBuffer();
  if (!audio.byteLength) throw new Error("Empty ElevenLabs audio response");
  return audio;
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
