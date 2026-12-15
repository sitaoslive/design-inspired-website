import { describe, expect, it } from "vitest";
import {
  isTrinityOwner,
  trinityMessageRole,
  TRINITY_ASSISTANT_NAME,
} from "@/domain/trinity-assistant";

describe("Private Trinity assistant", () => {
  it("preserves historical conversations under the canonical identity", () => {
    expect(TRINITY_ASSISTANT_NAME).toBe("TRINITY");
    expect(trinityMessageRole("muse")).toBe("trinity");
    expect(trinityMessageRole("trinity")).toBe("trinity");
    expect(trinityMessageRole("owner")).toBe("owner");
    expect(() => trinityMessageRole("unknown")).toThrow();
  });
  it("rejects other owners, other workspaces and missing configuration", () => {
    const owner = {
      role: "owner",
      userId: "hq-owner",
      configuredOwner: "hq-owner",
      workspaceId: "hq",
      verifiedWorkspace: "hq",
    };
    expect(isTrinityOwner(owner)).toBe(true);
    expect(isTrinityOwner({ ...owner, role: "member" })).toBe(false);
    expect(isTrinityOwner({ ...owner, userId: "art-owner" })).toBe(false);
    expect(isTrinityOwner({ ...owner, workspaceId: "art" })).toBe(false);
    expect(isTrinityOwner({ ...owner, verifiedWorkspace: null })).toBe(false);
    expect(isTrinityOwner({ ...owner, configuredOwner: undefined })).toBe(false);
  });
});
