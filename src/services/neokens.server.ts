// Neokens V2 Provider Adapter (https://v2.neokens.com/docs)
// OpenAI-compatible base URL: https://api.v2.neokens.com/v1
// Anthropic Messages endpoint: https://api.v2.neokens.com/v1/messages

import { logEvent } from "@/lib/logger";

export interface NeokensRuntimeConfig {
  configured: boolean;
  apiKey: string | null;
  maskedKey: string | null;
  baseUrl: string;
  anthropicUrl: string;
}

export interface NeokensModelItem {
  id: string;
  ownedBy: string;
}

export interface NeokensExecutionResult {
  text: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  latencyMs: number;
}

export function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (trimmed.length <= 8) return "****";
  return `${trimmed.slice(0, 4)}****${trimmed.slice(-4)}`;
}

export function getNeokensConfig(overrideKey?: string): NeokensRuntimeConfig {
  const rawKey = overrideKey?.trim() || process.env["NEOKENS_API_KEY"]?.trim() || "";
  const baseUrl = (process.env["NEOKENS_BASE_URL"] || "https://api.v2.neokens.com/v1").replace(
    /\/+$/,
    "",
  );
  const anthropicUrl = (process.env["NEOKENS_ANTHROPIC_URL"] || `${baseUrl}/messages`).replace(
    /\/+$/,
    "",
  );

  if (!rawKey) {
    return {
      configured: false,
      apiKey: null,
      maskedKey: null,
      baseUrl,
      anthropicUrl,
    };
  }

  return {
    configured: true,
    apiKey: rawKey,
    maskedKey: maskApiKey(rawKey),
    baseUrl,
    anthropicUrl,
  };
}

export async function fetchNeokensModels(overrideKey?: string): Promise<{
  ok: boolean;
  models: NeokensModelItem[];
  latencyMs: number;
  error?: string | undefined;
}> {
  const cfg = getNeokensConfig(overrideKey);
  if (!cfg.configured || !cfg.apiKey) {
    return {
      ok: false,
      models: [],
      latencyMs: 0,
      error: "CONFIGURATION REQUIRED: NEOKENS_API_KEY missing",
    };
  }

  const started = Date.now();
  try {
    const res = await fetch(`${cfg.baseUrl}/models`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
      },
    });
    const latencyMs = Date.now() - started;

    if (!res.ok) {
      return { ok: false, models: [], latencyMs, error: `neokens_http_${res.status}` };
    }

    const json: unknown = await res.json();
    const list =
      typeof json === "object" && json !== null && "data" in json && Array.isArray(json.data)
        ? json.data
        : [];

    const models: NeokensModelItem[] = [];
    for (const item of list) {
      if (
        typeof item === "object" &&
        item !== null &&
        "id" in item &&
        typeof item.id === "string"
      ) {
        models.push({
          id: item.id,
          ownedBy:
            "owned_by" in item && typeof item.owned_by === "string" ? item.owned_by : "neokens",
        });
      }
    }

    return { ok: true, models, latencyMs };
  } catch (err) {
    return {
      ok: false,
      models: [],
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : "neokens_network_error",
    };
  }
}

export async function executeNeokensChat(params: {
  model: string;
  systemInstructions: string;
  userPrompt: string;
  overrideKey?: string | undefined;
  timeoutMs?: number | undefined;
  maxOutputTokens?: number | undefined;
  imageUrls?: readonly string[] | undefined;
}): Promise<NeokensExecutionResult> {
  const cfg = getNeokensConfig(params.overrideKey);
  if (!cfg.configured || !cfg.apiKey) {
    throw new Error("neokens_configuration_required");
  }

  const maxOutput = params.maxOutputTokens ?? 2048;
  if (!Number.isSafeInteger(maxOutput) || maxOutput < 128 || maxOutput > 16000)
    throw new Error("Invalid Neokens output budget");
  const isAnthropic = params.model.toLowerCase().includes("claude");
  if (params.imageUrls?.length && (isAnthropic || params.imageUrls.length > 4))
    throw new Error("Use a verified OpenAI-compatible vision model with at most four images");
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs ?? 30_000);

  try {
    const res = isAnthropic
      ? await fetch(cfg.anthropicUrl, {
          method: "POST",
          signal: controller.signal,
          headers: {
            "x-api-key": cfg.apiKey,
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            model: params.model,
            max_tokens: maxOutput,
            system: params.systemInstructions,
            messages: [{ role: "user", content: params.userPrompt }],
          }),
        })
      : await fetch(`${cfg.baseUrl}/chat/completions`, {
          method: "POST",
          signal: controller.signal,
          headers: {
            Authorization: `Bearer ${cfg.apiKey}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            model: params.model,
            ...(params.maxOutputTokens === undefined ? {} : { max_completion_tokens: maxOutput }),
            messages: [
              { role: "system", content: params.systemInstructions },
              {
                role: "user",
                content: params.imageUrls?.length
                  ? [
                      { type: "text", text: params.userPrompt },
                      ...params.imageUrls.map((url) => ({
                        type: "image_url",
                        image_url: { url, detail: "high" },
                      })),
                    ]
                  : params.userPrompt,
              },
            ],
          }),
        });

    const latencyMs = Date.now() - started;

    if (!res.ok) {
      logEvent("warn", "neokens_request_failed", {
        status: res.status,
        duration_ms: latencyMs,
        outcome: res.status === 429 ? "rate_limited" : "http_error",
      });
      throw new Error(`neokens_http_${res.status}`);
    }

    const json: unknown = await res.json();
    if (typeof json !== "object" || json === null) {
      throw new Error("neokens_invalid_response");
    }

    let text = "";
    let inputTokens = 0;
    let outputTokens = 0;
    let cachedTokens = 0;

    if (isAnthropic && "content" in json && Array.isArray(json.content)) {
      for (const block of json.content) {
        if (
          typeof block === "object" &&
          block !== null &&
          "type" in block &&
          block.type === "text" &&
          "text" in block &&
          typeof block.text === "string"
        ) {
          text += block.text;
        }
      }
      if ("usage" in json && typeof json.usage === "object" && json.usage !== null) {
        const u = Object.fromEntries(Object.entries(json.usage));
        inputTokens = typeof u["input_tokens"] === "number" ? u["input_tokens"] : 0;
        outputTokens = typeof u["output_tokens"] === "number" ? u["output_tokens"] : 0;
        cachedTokens =
          typeof u["cache_read_input_tokens"] === "number" ? u["cache_read_input_tokens"] : 0;
      }
    } else if ("choices" in json && Array.isArray(json.choices)) {
      const first = json.choices[0];
      if (
        typeof first === "object" &&
        first !== null &&
        "message" in first &&
        typeof first.message === "object" &&
        first.message !== null &&
        "content" in first.message &&
        typeof first.message.content === "string"
      ) {
        text = first.message.content;
      }
      if ("usage" in json && typeof json.usage === "object" && json.usage !== null) {
        const u = Object.fromEntries(Object.entries(json.usage));
        inputTokens = typeof u["prompt_tokens"] === "number" ? u["prompt_tokens"] : 0;
        outputTokens = typeof u["completion_tokens"] === "number" ? u["completion_tokens"] : 0;
        const details =
          typeof u["prompt_tokens_details"] === "object" && u["prompt_tokens_details"] !== null
            ? Object.fromEntries(Object.entries(u["prompt_tokens_details"]))
            : null;
        cachedTokens =
          details && typeof details["cached_tokens"] === "number" ? details["cached_tokens"] : 0;
      }
    }

    return {
      text,
      model: params.model,
      inputTokens,
      outputTokens,
      cachedTokens,
      latencyMs,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchNeokensBalanceStatus(overrideKey?: string): Promise<{
  available: boolean;
  balanceLabel: string;
  reason?: string | undefined;
}> {
  const cfg = getNeokensConfig(overrideKey);
  if (!cfg.configured) {
    return {
      available: false,
      balanceLabel: "Unavailable",
      reason: "CONFIGURATION REQUIRED",
    };
  }
  return {
    available: false,
    balanceLabel: "Unavailable via V2 API",
    reason:
      "Neokens V2 manages prepaid wallet balance in the Neokens web console; local task accounting is tracked below.",
  };
}
