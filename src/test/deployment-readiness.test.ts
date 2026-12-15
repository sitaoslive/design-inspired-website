import { describe, expect, it } from "vitest";
import {
  hqWorkerEnabled,
  isDedicatedHqWorkspace,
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


describe("Dedicated HQ scheduler boundary", () => {
  it("accepts only the one bound workspace", () => {
    expect(isDedicatedHqWorkspace("hq", [{ id: "hq" }])).toBe(true);
    for (const rows of [null, [], [{ id: "art" }], [{ id: "hq" }, { id: "art" }]]) {
      expect(isDedicatedHqWorkspace("hq", rows)).toBe(false);
    }
    expect(isDedicatedHqWorkspace(null, [{ id: "hq" }])).toBe(false);
  });
  it("requires explicit activation in a dedicated HQ deployment", () => {
    expect(hqWorkerEnabled("hq", "true")).toBe(true);
    expect(hqWorkerEnabled("hq", undefined)).toBe(false);
    expect(hqWorkerEnabled("hq", "false")).toBe(false);
    expect(hqWorkerEnabled("art", "true")).toBe(false);
    expect(hqWorkerEnabled("factory", "true")).toBe(false);
    expect(hqWorkerEnabled(undefined, "true")).toBe(false);
  });
});
