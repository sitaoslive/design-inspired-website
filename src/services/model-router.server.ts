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
  let text = "";
  let usedModel = route.model;

  try {
    const stream =
      route.gatewayModel === "openai/gpt-5.4-nano"
        ? await streamResponse({
            model: "openai/gpt-5.4-nano",
            instructions: params.instructions,
            input,
          })
        : await streamResponse({
            model: "openai/gpt-6.1-sol",
            instructions: params.instructions,
            input,
          });
    for await (const event of stream) {
      if (event.type === "response.output_text.delta") {
        text += event.delta;
      }
    }
  } catch {
    // Automatic fallback to gpt-5.4-mini if primary model fails or rate-limits.
    usedModel = "openai/gpt-5.4-mini";
    const fallbackStream = await streamResponse({
      model: "openai/gpt-5.4-mini",
      instructions: params.instructions,
      input,
    });
    for await (const event of fallbackStream) {
      if (event.type === "response.output_text.delta") {
        text += event.delta;
      }
    }
  }

  const latencyMs = Date.now() - started;
  const ttlMs = params.cacheTtlMs ?? 15 * 60 * 1000;
  if (params.cacheKey) {
    RESPONSE_CACHE.set(params.cacheKey, {
      value: text,
      expiresAt: now + ttlMs,
    });
    if (params.db) {
      await params.db.from("model_response_cache").upsert({
        cache_key: params.cacheKey,
        model: usedModel,
        response_text: text,
        expires_at: new Date(now + ttlMs).toISOString(),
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
