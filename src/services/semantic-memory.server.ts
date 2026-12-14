import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { redactSensitiveContext } from "@/domain/ai-router";

const vectorSchema = z
  .array(z.number().finite().min(-1).max(1))
  .length(256)
  .refine((v) => v.some((x) => x !== 0));
const model = "text-embedding-3-small";
export function semanticMemoryEnabled() {
  return (
    process.env["TRINITY_SEMANTIC_MEMORY_ENABLED"] === "true" &&
    Boolean(process.env["OPENAI_API_KEY"]?.trim())
  );
}
async function embed(db: SupabaseClient, workspaceId: string, text: string) {
  if (!semanticMemoryEnabled()) throw new Error("Semantic memory disabled");
  const key = process.env["OPENAI_API_KEY"]?.trim();
  const input = redactSensitiveContext(text).slice(0, 6000);
  const cap = new TextEncoder().encode(input).length + 256;
  const reserved = await db.rpc("reserve_trinity_inference", {
    p_workspace: workspaceId,
    p_request: crypto.randomUUID(),
    p_provider: "openai",
    p_model: model,
    p_input: cap,
    p_output: 1,
  });
  if (reserved.error) throw new Error("Embedding budget or model pricing not configured");
  const attempt = z.object({ attemptId: z.string().uuid() }).parse(reserved.data).attemptId;
  const started = Date.now();
  let response: Response;
  let decoded: unknown;
  try {
    response = await fetch("https://api.openai.com/v1/embeddings", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(20000),
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({ model, input, dimensions: 256, encoding_format: "float" }),
    });
    if (!response.ok) throw new Error("Embedding unavailable");
    decoded = await response.json();
  } catch {
    await db.rpc("finish_trinity_inference", {
      p_workspace: workspaceId,
      p_attempt: attempt,
      p_outcome: "uncertain",
      p_input: null,
      p_output: null,
      p_latency: Date.now() - started,
      p_agent: "semantic_memory",
      p_category: "research",
      p_mode: "manual",
    });
    throw new Error("Embedding outcome requires review");
  }
  const parsed = z
    .object({
      data: z.array(z.object({ embedding: vectorSchema })).length(1),
      usage: z.object({ prompt_tokens: z.number().int().positive() }),
    })
    .safeParse(decoded);
  const settled = await db.rpc("finish_trinity_inference", {
    p_workspace: workspaceId,
    p_attempt: attempt,
    p_outcome: parsed.success ? "succeeded" : "uncertain",
    p_input: parsed.success ? parsed.data.usage.prompt_tokens : null,
    p_output: null,
    p_latency: Date.now() - started,
    p_agent: "semantic_memory",
    p_category: "research",
    p_mode: "manual",
  });
  if (settled.error || settled.data?.settled !== true || !parsed.success || !parsed.data.data[0])
    throw new Error("Embedding response requires review");
  return parsed.data.data[0].embedding;
}
export async function indexNextMemory(db: SupabaseClient, workspaceId: string, owner: string) {
  const next = await db.rpc("next_trinity_memory_entry", {
    p_workspace: workspaceId,
    p_owner: owner,
  });
  if (next.error) throw new Error("Semantic memory index unavailable");
  if (!next.data) return { indexed: false };
  const entry = z
    .object({
      id: z.string().uuid(),
      title: z.string(),
      content: z.string(),
      source_hash: z.string(),
    })
    .parse(next.data);
  const vector = await embed(db, workspaceId, entry.title + "\n" + entry.content);
  const saved = await db.rpc("save_trinity_memory_vector", {
    p_workspace: workspaceId,
    p_owner: owner,
    p_id: entry.id,
    p_hash: entry.source_hash,
    p_embedding: vector,
  });
  if (saved.error || saved.data !== true) throw new Error("Memory changed during indexing");
  return { indexed: true };
}
export async function semanticRecall(
  db: SupabaseClient,
  workspaceId: string,
  owner: string,
  question: string,
) {
  if (!semanticMemoryEnabled()) return [];
  const { count, error } = await db
    .from("trinity_memory_vectors")
    .select("entry_id", { count: "exact", head: true })
    .eq("workspace_id", workspaceId);
  if (error || !count) return [];
  const vector = await embed(db, workspaceId, question);
  const matched = await db.rpc("match_trinity_memory", {
    p_workspace: workspaceId,
    p_owner: owner,
    p_embedding: vector,
  });
  if (matched.error) throw new Error("Semantic search unavailable");
  return z
    .array(
      z.object({
        id: z.string(),
        title: z.string(),
        content: z.string(),
        updated_at: z.string(),
        similarity: z.number(),
      }),
    )
    .parse(matched.data);
}
