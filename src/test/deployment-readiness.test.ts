import { describe, expect, it } from "vitest";
import {
  projectReference,
  verifyDeploymentTarget,
  workerTickCompleted,
} from "@/domain/deployment-readiness";

describe("deployment target and worker truthfulness", () => {
  it("requires explicit matching server and frontend project references", () => {
    const valid = "https://abc123.supabase.co";
    expect(verifyDeploymentTarget("abc123", valid, valid).ok).toBe(true);
    expect(verifyDeploymentTarget("abc123", valid, "https://other.supabase.co").ok).toBe(false);
    expect(verifyDeploymentTarget(undefined, valid, valid).ok).toBe(false);
    expect(verifyDeploymentTarget("abc123", valid, undefined).ok).toBe(false);
    for (const bad of [
      "http://abc123.supabase.co",
      "https://abc123.supabase.co.evil.example",
      "https://user@abc123.supabase.co",
      "https://abc123.supabase.co/path",
      "https://abc123.supabase.co?key=secret",
    ]) {
      expect(projectReference(bad)).toBeNull();
    }
  });
  it("does not mark partial failures as successful ticks", () => {
    expect(workerTickCompleted({ status: "fulfilled", value: { processed: 0 } })).toBe(true);
    for (const value of [
      { pollFailed: true },
      { delivered: false },
      { reason: "partial_or_unavailable" },
      { reason: "configuration_required" },
      { status: "review" },
      { drafted: false },
      { ready: false },
    ]) {
      expect(workerTickCompleted({ status: "fulfilled", value })).toBe(false);
    }
    expect(workerTickCompleted({ status: "rejected", reason: "failure" })).toBe(false);
  });
});
