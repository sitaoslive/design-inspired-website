// Standalone Server AI Gateway adapter (Neokens V2 primary, direct OpenAI / Anthropic fallback).
// Zero external platform lock-in; fails closed when server API keys are absent.

import { getNeokensConfig } from "./neokens.server";

export class GatewayError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.name = "GatewayError";
    this.status = status;
  }
}

export class RateLimitError extends GatewayError {
  constructor(message = "Rate limit exceeded") {
    super(message, 429);
    this.name = "RateLimitError";
  }
}

export class PaymentRequiredError extends GatewayError {
  constructor(message = "Provider balance exhausted") {
    super(message, 402);
    this.name = "PaymentRequiredError";
  }
}

export type GatewayContentPart =
  | { type: "input_text"; text: string }
  | { type: "input_image"; image_url: string; detail?: "auto" | "low" | "high" };

export interface StreamResponseParams {
  model: string;
  instructions: string;
  input: Array<{
    role: "user" | "assistant" | "system";
    content: string | GatewayContentPart[];
  }>;
  text?: {
    format?: {
      type: "json_schema";
      name: string;
      schema: Record<string, unknown>;
      strict?: boolean;
    };
  };
}

export type StreamDeltaEvent = {
  type: "response.output_text.delta";
  delta: string;
};

function toOpenAiMessages(params: StreamResponseParams): Array<Record<string, unknown>> {
  const messages: Array<Record<string, unknown>> = [
    { role: "system", content: params.instructions },
  ];
  for (const msg of params.input) {
    if (typeof msg.content === "string") {
      messages.push({ role: msg.role, content: msg.content });
      continue;
    }
    const parts = msg.content.map((part) => {
      if (part.type === "input_text") {
        return { type: "text", text: part.text };
      }
      return {
        type: "image_url",
        image_url: { url: part.image_url, detail: part.detail ?? "auto" },
      };
    });
    messages.push({ role: msg.role, content: parts });
  }
  return messages;
}

function normalizeModelId(raw: string): string {
  // Strip optional vendor prefix when forwarding directly to OpenAI
  const slash = raw.indexOf("/");
  return slash >= 0 ? raw.slice(slash + 1) : raw;
}

function extractChatText(json: unknown): string {
  if (typeof json !== "object" || json === null) return "";
  if ("choices" in json && Array.isArray(json.choices)) {
    const first: unknown = json.choices[0];
    if (
      typeof first === "object" &&
      first !== null &&
      "message" in first &&
      typeof first.message === "object" &&
      first.message !== null &&
      "content" in first.message &&
      typeof first.message.content === "string"
    ) {
      return first.message.content;
    }
  }
  if ("content" in json && Array.isArray(json.content)) {
    const first: unknown = json.content[0];
    if (
      typeof first === "object" &&
      first !== null &&
      "text" in first &&
      typeof first.text === "string"
    ) {
      return first.text;
    }
  }
  return "";
}

function resolveEndpointAndAuth(requestedModel: string): {
  kind: "openai_compat" | "anthropic";
  url: string;
  headers: Record<string, string>;
  model: string;
} {
  const neokens = getNeokensConfig();
  const useAnthropicViaNeokens =
    neokens.configured && requestedModel.toLowerCase().includes("claude");

  if (neokens.configured && neokens.apiKey) {
    if (useAnthropicViaNeokens) {
      return {
        kind: "anthropic",
        url: neokens.anthropicUrl,
        headers: {
          "x-api-key": neokens.apiKey,
          "anthropic-version": "2023-06-01",
          "content-type": "application/json",
        },
        model: normalizeModelId(requestedModel),
      };
    }
    return {
      kind: "openai_compat",
      url: `${neokens.baseUrl}/chat/completions`,
      headers: {
        Authorization: `Bearer ${neokens.apiKey}`,
        "content-type": "application/json",
      },
      model: requestedModel,
    };
  }

  const openaiKey = process.env["OPENAI_API_KEY"]?.trim();
  if (openaiKey) {
    const base = (process.env["OPENAI_BASE_URL"] || "https://api.openai.com/v1").replace(
      /\/+$/,
      "",
    );
    return {
      kind: "openai_compat",
      url: `${base}/chat/completions`,
      headers: {
        Authorization: `Bearer ${openaiKey}`,
        "content-type": "application/json",
      },
      model: normalizeModelId(requestedModel),
    };
  }

  const anthropicKey = process.env["ANTHROPIC_API_KEY"]?.trim();
  if (anthropicKey) {
    return {
      kind: "anthropic",
      url: "https://api.anthropic.com/v1/messages",
      headers: {
        "x-api-key": anthropicKey,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      model: normalizeModelId(requestedModel),
    };
  }

  throw new GatewayError(
    "Missing AI provider credentials: set NEOKENS_API_KEY (or OPENAI_API_KEY / ANTHROPIC_API_KEY) in server secrets.",
    503,
  );
}

export async function streamResponse(
  params: StreamResponseParams,
): Promise<AsyncIterable<StreamDeltaEvent>> {
  const target = resolveEndpointAndAuth(params.model);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45_000);

  try {
    let body: Record<string, unknown>;
    if (target.kind === "anthropic") {
      const promptText = params.input
        .map((m) =>
          typeof m.content === "string"
            ? m.content
            : m.content
                .map((c) => (c.type === "input_text" ? c.text : "[image reference attached]"))
                .join("\n"),
        )
        .join("\n");
      body = {
        model: target.model,
        max_tokens: 4096,
        system: params.instructions,
        messages: [{ role: "user", content: promptText }],
      };
    } else {
      body = {
        model: target.model,
        messages: toOpenAiMessages(params),
        ...(params.text?.format
          ? {
              response_format: {
                type: "json_schema",
                json_schema: {
                  name: params.text.format.name,
                  schema: params.text.format.schema,
                  strict: params.text.format.strict ?? true,
                },
              },
            }
          : {}),
      };
    }

    const res = await fetch(target.url, {
      method: "POST",
      signal: controller.signal,
      headers: target.headers,
      body: JSON.stringify(body),
    });

    if (res.status === 402) throw new PaymentRequiredError();
    if (res.status === 429) throw new RateLimitError();
    if (!res.ok) throw new GatewayError(`provider_http_${res.status}`, res.status);

    const json: unknown = await res.json();
    const text = extractChatText(json);
    if (!text) {
      throw new GatewayError("Empty response returned by AI provider", 502);
    }

    return {
      async *[Symbol.asyncIterator]() {
        yield { type: "response.output_text.delta", delta: text };
      },
    };
  } finally {
    clearTimeout(timer);
  }
}
