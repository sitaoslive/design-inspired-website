import { describe, expect, it } from "vitest";
import {
  checkBusinessAssignments,
  type BusinessAssignment,
} from "../../packages/trinity-core/src/business-assignment";

function assignment(role: BusinessAssignment["role"], n: number): BusinessAssignment {
  return {
    businessId: role,
    role,
    environment: "production",
    supabaseProjectRef: String(n).repeat(20),
    n8nOrigin: "https://automation.example.com",
    n8nAccountRef: "account-" + n,
    deploymentOrigin: "https://" + role + ".example.com",
    secretNamespace: "business-" + n,
  };
}

describe("Independent business assignments", () => {
  it("accepts separate identities without claiming live connection", () => {
    const result = checkBusinessAssignments([
      assignment("hq", 1),
      assignment("art", 2),
      assignment("client", 3),
    ]);
    expect(result.eligibleForConnectionCheck).toBe(true);
    expect(result.liveVerified).toBe(false);
  });
  it("rejects reuse of HQ resources for art or future clients", () => {
    const hq = assignment("hq", 1);
    const art = { ...hq, businessId: "art", role: "art" as const };
    const result = checkBusinessAssignments([hq, art]);
    expect(result.eligibleForConnectionCheck).toBe(false);
    expect(result.blockers).toHaveLength(4);
  });
  it("rejects missing HQ and duplicate tenant environments", () => {
    expect(checkBusinessAssignments([assignment("art", 2)]).eligibleForConnectionCheck).toBe(
      false,
    );
    const hq = assignment("hq", 1);
    expect(checkBusinessAssignments([hq, hq]).eligibleForConnectionCheck).toBe(false);
  });
});
