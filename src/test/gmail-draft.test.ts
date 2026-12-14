import { describe, expect, it } from "vitest";
import { assertSafeGmailDraftHeaders } from "@/services/external-adapters.server";

describe("Gmail draft header validation", () => {
  it("accepts a single email recipient and a plain subject", () => {
    expect(() => assertSafeGmailDraftHeaders("studio@example.com", "Project update")).not.toThrow();
  });

  it("rejects invalid recipients and CRLF/control characters in subjects", () => {
    expect(() => assertSafeGmailDraftHeaders("not-an-email", "Project update")).toThrow();
    expect(() =>
      assertSafeGmailDraftHeaders("studio@example.com", "Hello\r\nBcc: attacker@example.com"),
    ).toThrow();
    expect(() => assertSafeGmailDraftHeaders("studio@example.com", "Hello\u0000World")).toThrow();
  });
});
