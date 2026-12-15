import { describe, expect, it } from "vitest";
import { legacyN8nSettings } from "@/domain/legacy-n8n-policy";

const settings = {
  role: "hq",
  enabled: "true",
  baseUrl: "https://n8n.example.com",
  secret: "s".repeat(32),
};

describe("Legacy n8n dispatch policy", () => {
  it("accepts only an explicitly activated private HQ configuration", () => {
    expect(legacyN8nSettings(settings)?.origin).toBe("https://n8n.example.com");
    expect(legacyN8nSettings({ ...settings, role: "art" })).toBeNull();
    expect(legacyN8nSettings({ ...settings, enabled: undefined })).toBeNull();
    expect(legacyN8nSettings({ ...settings, secret: "short" })).toBeNull();
  });
  it("rejects insecure origins, credentials and arbitrary path or query parameters", () => {
    for (const baseUrl of [
      "http://n8n.example.com",
      "https://user:pass@n8n.example.com",
      "https://n8n.example.com/webhook",
      "https://n8n.example.com?token=abc",
      "https://n8n.example.com#fragment",
    ]) {
      expect(legacyN8nSettings({ ...settings, baseUrl })).toBeNull();
    }
  });
});
