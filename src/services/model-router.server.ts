// Unified Model Routing, Caching, and Cost Optimization Engine.
// Keeps in-app LLM calls on @lovable.dev/ai-gateway per AGENTS.md and routes
// specialized media/scraping tasks to configured provider adapters.

import type { SupabaseClient } from "@supabase/supabase-js";
import { streamResponse } from "@lovable.dev/ai-gateway";

export type TaskTier = "fast_cheap" | "balanced" | "high_reasoning" | "media_video" | "media_image" | "scrape";

type GatewayModel = Parameters<typeof streamResponse>[0]["model"];

export interface RouteDecision {
  provider: "lovable_gateway" | "fal_ai" | "ltx_studio" | "apify";
  model: string;
  gatewayModel?: GatewayModel;
  estimatedCostPer1kCents: number;
}

const TASK_ROUTES: Record<TaskTier, RouteDecision> = {
  fast_cheap: {
    provider: "lovable_gateway",
    model: "openai/gpt-5.4-nano",
    gatewayModel: "openai/gpt-5.4-nano",
    estimatedCostPer1kCents: 1,
  },
  balanced: {
    provider: "lovable_gateway",
    model: "openai/gpt-6.1-sol",
    gatewayModel: "openai/gpt-6.1-sol",
    estimatedCostPer1kCents: 3,
  },
  high_reasoning: {
    provider: "lovable_gateway",
    model: "openai/gpt-6.1-sol",
    gatewayModel: "openai/gpt-6.1-sol",
    estimatedCostPer1kCents: 12,
  },
  media_video: {
    provider: "ltx_studio",
    model: "ltx-video-v2",
    estimatedCostPer1kCents: 150,
  },
  media_image: {
    provider: "fal_ai",
    model: "fal-ai/flux-pro/v1.1",
    estimatedCostPer1kCents: 40,
  },
  scrape: {
    provider: "apify",
    model: "apify/web-scraper",
    estimatedCostPer1kCents: 10,
  },
};

interface CacheEntry {
  value: string;
  expiresAt: number;
}

const RESPONSE_CACHE = new Map<string, CacheEntry>();

export function selectModelRoute(tier: TaskTier): RouteDecision {
  return TASK_ROUTES[tier];
}

type TextStreamEvent = { type: string; delta?: unknown };

async function collectText(stream: AsyncIterable<TextStreamEvent>): Promise<string> {
  let text = "";
  for await (const event of stream) {
    if (event.type === "response.output_text.delta" && typeof event.delta === "string") {
      text += event.delta;
    }
  }
  return text;
}

export async function readTextWithFallback(
  primary: () => Promise<AsyncIterable<TextStreamEvent>>,
  fallback: () => Promise<AsyncIterable<TextStreamEvent>>,
): Promise<{ text: string; usedFallback: boolean }> {
  try {
    return { text: await collectText(await primary()), usedFallback: false };
  } catch {
    // A failed stream may already have emitted partial text. Replace it entirely
    // with the fallback response instead of concatenating two incomplete answers.
    return { text: await collectText(await fallback()), usedFallback: true };
  }
}

export async function runRoutedTextTask(params: {
  db?: SupabaseClient;
  workspaceId?: string;
  taskKind: string;
  tier: "fast_cheap" | "balanced" | "high_reasoning";
  instructions: string;
  prompt: string;
  cacheKey?: string;
  cacheTtlMs?: number;
}): Promise<{ text: string; model: string; cacheHit: boolean }> {
  const now = Date.now();
  if (params.cacheKey) {
    if (params.db) {
      const { data: dbHit } = await params.db
        .from("model_response_cache")
        .select("response_text, expires_at")
        .eq("cache_key", params.cacheKey)
        .maybeSingle();
      if (
        dbHit &&
        typeof dbHit.response_text === "string" &&
        typeof dbHit.expires_at === "string" &&
        new Date(dbHit.expires_at).getTime() > now
      ) {
        if (params.workspaceId) {
          await params.db.from("model_usage_logs").insert({
            workspace_id: params.workspaceId,
            task_kind: params.taskKind,
            provider: "cache",
            model: "postgres-ttl",
            cache_hit: true,
            input_tokens: 0,
            output_tokens: 0,
            estimated_cost_usd_cents: 0,
            latency_ms: 0,
          });
        }
        return { text: dbHit.response_text, model: "cache", cacheHit: true };
      }
    }
    const cached = RESPONSE_CACHE.get(params.cacheKey);
    if (cached && cached.expiresAt > now) {
      if (params.db && params.workspaceId) {
        await params.db.from("model_usage_logs").insert({
          workspace_id: params.workspaceId,
          task_kind: params.taskKind,
          provider: "cache",
          model: "memory-ttl",
          cache_hit: true,
          input_tokens: 0,
          output_tokens: 0,
          estimated_cost_usd_cents: 0,
          latency_ms: 0,
        });
      }
      return { text: cached.value, model: "cache", cacheHit: true };
    }
  }

  const route = selectModelRoute(params.tier);
  const started = Date.now();
  const input = [{ role: "user" as const, content: [{ type: "input_text" as const, text: params.prompt }] }];
  let usedModel = route.model;
  const routed = await readTextWithFallback(
    () =>
      route.gatewayModel === "openai/gpt-5.4-nano"
        ? streamResponse({
            model: "openai/gpt-5.4-nano",
            instructions: params.instructions,
            input,
          })
        : streamResponse({
            model: "openai/gpt-6.1-sol",
            instructions: params.instructions,
            input,
          }),
    () =>
      streamResponse({
        model: "openai/gpt-5.4-mini",
        instructions: params.instructions,
        input,
      }),
  );
  const text = routed.text;
  if (routed.usedFallback) usedModel = "openai/gpt-5.4-mini";

  const latencyMs = Date.now() - started;
  const ttlMs = params.cacheTtlMs ?? 15 * 60 * 1000;
  const expiresAt = Date.now() + ttlMs;
  if (params.cacheKey) {
    RESPONSE_CACHE.set(params.cacheKey, {
      value: text,
      expiresAt,
    });
    if (params.db) {
      await params.db.from("model_response_cache").upsert({
        cache_key: params.cacheKey,
        model: usedModel,
        response_text: text,
        expires_at: new Date(expiresAt).toISOString(),
      });
    }
  }

  const approxTokens = Math.ceil((params.prompt.length + text.length) / 4);
  const estCost = Math.max(1, Math.round((approxTokens / 1000) * route.estimatedCostPer1kCents));

  if (params.db && params.workspaceId) {
    await params.db.from("model_usage_logs").insert({
      workspace_id: params.workspaceId,
      task_kind: params.taskKind,
      provider: route.provider,
      model: usedModel,
      cache_hit: false,
      input_tokens: Math.ceil(params.prompt.length / 4),
      output_tokens: Math.ceil(text.length / 4),
      estimated_cost_usd_cents: estCost,
      latency_ms: latencyMs,
    });
  }

  return { text, model: usedModel, cacheHit: false };
}
