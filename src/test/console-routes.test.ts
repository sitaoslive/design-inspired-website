import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";
import { routeTree } from "@/routeTree.gen";
import { appendLegalFooter, sendEmailViaGhl } from "@/services/ghl.server";
import { verifyStripeWebhookSignature } from "@/services/stripe.server";
import { checkRateLimitEdge } from "@/lib/rate-limit.server";
import { manualProspectInputSchema } from "@/lib/console-schemas";
import { readJwtAssuranceLevel } from "@/services/supabase-console.server";

function tokenWithAal(aal: string): string {
  const payload = btoa(JSON.stringify({ aal }))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  return `header.${payload}.signature`;
}

describe("Console & Portal routes", () => {
  it("registers all Console, Portal, and Webhook routes in routeTree", () => {
    const router = createRouter({
      routeTree,
      context: { queryClient: new QueryClient() },
    });

    const paths = [
      "/console",
      "/console/muse",
      "/console/trinity",
      "/console/queue",
      "/console/prospects",
      "/console/pipeline",
      "/console/dashboard",
      "/console/brain",
      "/console/models",
      "/studio",
      "/portal/sample-token-1234567890",
      "/api/v1/webhooks/n8n",
      "/api/v1/webhooks/ghl",
      "/api/v1/webhooks/stripe",
    ];

    for (const p of paths) {
      const matches = router.matchRoutes(p);
      expect(matches.at(-1)?.routeId).not.toBe(rootRouteId);
    }
  });
});

describe("Guardrails & Security", () => {
  it("appends legal footer and refuses GHL send unless status is sending", async () => {
    const body = appendLegalFooter("Hello from Trinity AI Studio");
    expect(body).toContain("Trinity AI Studio");
    expect(body).toContain("Unsubscribe:");

    await expect(
      sendEmailViaGhl({
        messageStatus: "draft",
        to: "test@example.com",
        subject: "Test",
        bodyText: "Body",
        idempotencyKey: "11111111-1111-1111-1111-111111111111",
      }),
    ).rejects.toThrow("ghl_refused_message_not_sending");
  });

  it("verifies valid Stripe webhook signatures and rejects tampered payloads", async () => {
    const secret = "whsec_test_secret";
    const payload = JSON.stringify({ id: "evt_1", type: "checkout.session.completed" });
    const ts = Math.floor(Date.now() / 1000);
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${ts}.${payload}`));
    const hex = Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, "0")).join("");
    const header = `t=${ts},v1=${hex}`;

    expect(await verifyStripeWebhookSignature(payload, header, secret)).toBe(true);
    expect(await verifyStripeWebhookSignature(`${payload}x`, header, secret)).toBe(false);
  });

  it("enforces manual prospect source_url and decision_maker_source_url rules", () => {
    const missingSource = manualProspectInputSchema.safeParse({
      company_name: "Acme",
      domain: "acme.com",
      segment: "ecommerce",
      source_url: "",
      channel_kind: "email",
      channel_value: "hi@acme.com",
      channel_source_url: "https://acme.com/contact",
    });
    expect(missingSource.success).toBe(false);

    const valid = manualProspectInputSchema.safeParse({
      company_name: "Acme",
      domain: "ACME.COM",
      segment: "ecommerce",
      source_url: "https://acme.com",
      channel_kind: "email",
      channel_value: "hi@acme.com",
      channel_source_url: "https://acme.com/contact",
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.domain).toBe("acme.com");
    }
  });

  it("reads the current Supabase session assurance level from its verified JWT", () => {
    expect(readJwtAssuranceLevel(tokenWithAal("aal2"))).toBe("aal2");
    expect(readJwtAssuranceLevel(tokenWithAal("aal1"))).toBe("aal1");
    expect(readJwtAssuranceLevel("malformed-token")).toBeNull();
    expect(readJwtAssuranceLevel("header.%%% .signature")).toBeNull();
  });

  it("fails closed on edge rate-limit RPC failures and respects boolean decisions", async () => {
    expect(
      (
        await checkRateLimitEdge(
          { rpc: async () => ({ data: null, error: { message: "db_down" } }) },
          "ip:1",
          5,
        )
      ).allowed,
    ).toBe(false);

    expect(
      (await checkRateLimitEdge({ rpc: async () => ({ data: true, error: null }) }, "ip:1", 5))
        .allowed,
    ).toBe(true);

    expect(
      (await checkRateLimitEdge({ rpc: async () => ({ data: false, error: null }) }, "ip:1", 5))
        .allowed,
    ).toBe(false);
  });
});
