import { afterEach, describe, expect, it } from "vitest";
import {
  enforceSessionInactivity,
  readJwtSessionKey,
  SEVEN_DAYS_IDLE_SECONDS,
} from "@/services/supabase-console.server";

function makeJwt(claims: Record<string, unknown>): string {
  const payload = btoa(JSON.stringify(claims))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  return `header.${payload}.signature`;
}

describe("Server 7-day idle session policy", () => {
  const origEnv = process.env["ENFORCE_IDLE_SESSION_TIMEOUT"];
  afterEach(() => {
    if (origEnv === undefined) delete process.env["ENFORCE_IDLE_SESSION_TIMEOUT"];
    else process.env["ENFORCE_IDLE_SESSION_TIMEOUT"] = origEnv;
  });

  it("derives stable SHA-256 keys from verified session_id claims across token refreshes", async () => {
    const t1 = makeJwt({ session_id: "sess-123", iat: 100 });
    const t2 = makeJwt({ session_id: "sess-123", iat: 200 });
    const t3 = makeJwt({ session_id: "sess-999", iat: 200 });
    const k1 = await readJwtSessionKey(t1);
    const k2 = await readJwtSessionKey(t2);
    const k3 = await readJwtSessionKey(t3);
    expect(k1).toMatch(/^[a-f0-9]{64}$/);
    expect(k1).toBe(k2);
    expect(k1).not.toBe(k3);
    expect(await readJwtSessionKey("malformed")).toBeNull();
    expect(await readJwtSessionKey(makeJwt({ iat: 300 }))).toBeNull();
  });

  it("permits active sessions and rejects sessions idle past 7 days", async () => {
    const token = makeJwt({ session_id: "sess-active" });
    let capturedSeconds = 0;

    await expect(
      enforceSessionInactivity(
        {
          rpc: async (_fn: string, params: Record<string, unknown>) => {
            capturedSeconds = Number(params["p_idle_seconds"]);
            return { data: true, error: null };
          },
        },
        "user-1",
        token,
      ),
    ).resolves.toBeUndefined();
    expect(capturedSeconds).toBe(SEVEN_DAYS_IDLE_SECONDS);

    await expect(
      enforceSessionInactivity(
        { rpc: async () => ({ data: false, error: null }) },
        "user-1",
        token,
      ),
    ).rejects.toThrow("7 days of inactivity");
  });

  it("fails closed on database error when ENFORCE_IDLE_SESSION_TIMEOUT=true", async () => {
    process.env["ENFORCE_IDLE_SESSION_TIMEOUT"] = "true";
    const token = makeJwt({ session_id: "sess-strict" });

    await expect(
      enforceSessionInactivity(
        {
          rpc: async () => ({
            data: null,
            error: { code: "42883", message: "function does not exist" },
          }),
        },
        "user-1",
        token,
      ),
    ).rejects.toThrow("Unable to verify session activity");
  });
});
