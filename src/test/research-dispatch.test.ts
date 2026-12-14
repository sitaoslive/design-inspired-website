import { createClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dispatchN8nResearchRun } from "@/lib/console-prospects.server";
import { requireWorkspaceMember } from "@/services/supabase-console.server";
import { checkRateLimitEdge } from "@/lib/rate-limit.server";
import { findReusableResearch } from "@/services/research.server";
import { dispatchN8nJob } from "@/services/n8n.server";

vi.mock("@/services/supabase-console.server", () => ({
  requireWorkspaceMember: vi.fn(),
  appendConsoleEvent: vi.fn(),
  isMissingTableError: vi.fn(() => false),
}));

vi.mock("@/lib/rate-limit.server", () => ({
  checkRateLimitEdge: vi.fn(async () => ({ allowed: true })),
}));

vi.mock("@/services/research.server", () => ({
  findReusableResearch: vi.fn(),
}));

vi.mock("@/services/n8n.server", () => ({
  dispatchN8nJob: vi.fn(),
}));

function makeFakeDb() {
  return createClient("http://localhost:54321", "test-anon-key", {
    global: {
      fetch: async () => new Response("{}", { status: 200 }),
    },
  });
}

describe("n8n research dispatch gate", () => {
  const origPaid = process.env["TRINITY_ENABLE_PAID_RESEARCH"];
  const origUrl = process.env["N8N_BASE_URL"];
  const origSecret = process.env["N8N_HMAC_SECRET"];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(requireWorkspaceMember).mockResolvedValue({
      userId: "owner-1",
      workspaceId: "ws-1",
      role: "owner",
      db: makeFakeDb(),
    });
  });

  afterEach(() => {
    if (origPaid === undefined) delete process.env["TRINITY_ENABLE_PAID_RESEARCH"];
    else process.env["TRINITY_ENABLE_PAID_RESEARCH"] = origPaid;
    if (origUrl === undefined) delete process.env["N8N_BASE_URL"];
    else process.env["N8N_BASE_URL"] = origUrl;
    if (origSecret === undefined) delete process.env["N8N_HMAC_SECRET"];
    else process.env["N8N_HMAC_SECRET"] = origSecret;
  });

  it("refuses external research dispatch when paid research is not explicitly enabled", async () => {
    delete process.env["TRINITY_ENABLE_PAID_RESEARCH"];
    const res = await dispatchN8nResearchRun({
      segment: "ecommerce",
      query: "luxury skincare",
      limit: 10,
    });
    expect(res.dispatched).toBe(false);
    expect(res.jobId).toBe("not_started");
    expect(dispatchN8nJob).not.toHaveBeenCalled();
  });

  it("skips dispatch when existing database or 24h research cache covers the query", async () => {
    process.env["TRINITY_ENABLE_PAID_RESEARCH"] = "true";
    process.env["N8N_BASE_URL"] = "https://n8n.example.com";
    process.env["N8N_HMAC_SECRET"] = "test-hmac-secret";
    vi.mocked(findReusableResearch).mockResolvedValue({
      reused: true,
      source: "cache",
      existingMatches: 0,
      cacheFingerprint: "research:ecommerce:skincare:",
      message: "Skipped external research: fresh 24h research cache entry exists.",
    });

    const res = await dispatchN8nResearchRun({
      segment: "ecommerce",
      query: "skincare",
      limit: 10,
    });
    expect(res.dispatched).toBe(false);
    expect(res.jobId).toBe("cache_hit");
    expect(dispatchN8nJob).not.toHaveBeenCalled();
  });

  it("dispatches signed research.run job when enabled, configured, and uncached", async () => {
    process.env["TRINITY_ENABLE_PAID_RESEARCH"] = "true";
    process.env["N8N_BASE_URL"] = "https://n8n.example.com";
    process.env["N8N_HMAC_SECRET"] = "test-hmac-secret";
    vi.mocked(findReusableResearch).mockResolvedValue({
      reused: false,
      source: "miss",
      existingMatches: 0,
      cacheFingerprint: "research:ecommerce:skincare:",
      message: "No fresh cached research found.",
    });
    vi.mocked(dispatchN8nJob).mockResolvedValue({ jobId: "job-99", dispatched: true });

    const res = await dispatchN8nResearchRun({
      segment: "ecommerce",
      query: "skincare",
      limit: 10,
    });
    expect(res).toEqual({ jobId: "job-99", dispatched: true });
    expect(checkRateLimitEdge).toHaveBeenCalled();
    expect(dispatchN8nJob).toHaveBeenCalledTimes(1);
  });
});
