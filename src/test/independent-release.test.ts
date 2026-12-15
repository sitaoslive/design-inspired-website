import { describe, expect, it } from "vitest";
import { checkIndependentReleases, type AppRelease } from "@/domain/independent-release";

function fixture(): AppRelease[] {
  return (["hq", "art", "factory"] as const).map((role, index) => ({
    role,
    repository: "trinityaishop/trinity-" + role,
    visibility: "private",
    productionProjectRef: String(index * 2 + 1).repeat(20),
    stagingProjectRef: String(index * 2 + 2).repeat(20),
    productionOrigin: "https://" + role + ".example.com",
    stagingOrigin: "https://" + role + "-stage.example.com",
    revision: "a".repeat(40),
    sharedEngineVersion: "1.0.0",
    checks: { build: true, isolation: true, migrations: true, sandbox: true, rollback: true },
  }));
}

describe("Independent application release contract", () => {
  it("allows a complete manifest for review, never as proof of deployment", () => {
    expect(checkIndependentReleases(fixture())).toEqual({
      eligibleForReview: true,
      blockers: [],
      liveVerified: false,
    });
  });
  it("rejects private destinations owned by the former source account", () => {
    const apps = fixture();
    apps[0]!.repository = "sitaoslive/trinity-hq";
    expect(checkIndependentReleases(apps).blockers).toContain(
      "hq: private repository not verified",
    );
  });
  it("rejects sharing a database or origin across applications or environments", () => {
    const apps = fixture();
    apps[1]!.stagingProjectRef = apps[0]!.productionProjectRef;
    apps[2]!.productionOrigin = apps[2]!.stagingOrigin;
    const result = checkIndependentReleases(apps);
    expect(result.blockers).toContain("art: missing or reused database");
    expect(result.blockers).toContain("factory: missing or reused origin");
  });
  it("blocks public repositories, unpinned versions, missing checks and missing apps", () => {
    const apps = fixture();
    apps[0]!.visibility = "public";
    apps[0]!.sharedEngineVersion = "^1.0.0";
    apps[1]!.checks.isolation = false;
    apps.pop();
    expect(checkIndependentReleases(apps).eligibleForReview).toBe(false);
    expect(checkIndependentReleases(apps).blockers).toHaveLength(5);
  });
});
