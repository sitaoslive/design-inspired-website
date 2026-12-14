import { describe, expect, it } from "vitest";
import { compileClientBrief } from "@/domain/client-education";
const brief = {
  identity: "Verified luxury artwork business",
  audience: "",
  catalogue: "",
  brand: "",
  sales: "",
  shipping: "",
  marketing: "",
  limits: "",
};
describe("Client education", () => {
  it("keeps unspecified facts unknown", () => {
    const result = compileClientBrief(brief);
    expect(result).toContain("Verified luxury artwork business");
    expect(result).toContain("Fulfillment, shipping, insurance and returns:\nNot provided");
  });
  it("rejects unexpected authority and oversized input", () => {
    expect(() => compileClientBrief({ ...brief, workspaceId: "other" })).toThrow();
    expect(() => compileClientBrief({ ...brief, identity: "a".repeat(1401) })).toThrow();
    expect(() => compileClientBrief({ ...brief, identity: "" })).toThrow();
  });
});
