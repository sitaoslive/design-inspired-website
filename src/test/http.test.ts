import { describe, expect, it } from "vitest";
import { readBoundedRequestText } from "@/lib/http.server";

describe("bounded webhook body reader", () => {
  it("reads a request body within the configured limit", async () => {
    const request = new Request("https://example.test/webhook", {
      method: "POST",
      body: "hello",
    });

    await expect(readBoundedRequestText(request, 5)).resolves.toBe("hello");
  });

  it("rejects an oversized body without returning partial content", async () => {
    const request = new Request("https://example.test/webhook", {
      method: "POST",
      body: "payload-too-large",
    });

    await expect(readBoundedRequestText(request, 4)).resolves.toBeNull();
  });

  it("handles requests without a body", async () => {
    const request = new Request("https://example.test/webhook", { method: "POST" });
    await expect(readBoundedRequestText(request, 10)).resolves.toBe("");
  });
});
