import { afterEach, describe, expect, it } from "vitest";
import {
  hasValidMediaSignature,
  isAllowedProviderMediaUrl,
} from "@/lib/studio-media-storage.server";

afterEach(() => {
  delete process.env["STUDIO_MEDIA_ALLOWED_HOSTS"];
});

describe("private provider media validation", () => {
  it("allows HTTPS only on the selected provider's allowlisted host family", () => {
    expect(isAllowedProviderMediaUrl("https://api.ltx.studio/v1/video.mp4", "ltx_studio")).toBe(
      true,
    );
    expect(isAllowedProviderMediaUrl("https://v3.fal.media/image/123.webp", "fal_ai")).toBe(true);
    expect(isAllowedProviderMediaUrl("https://v3.fal.media/image/123.webp", "ltx_studio")).toBe(
      false,
    );
    expect(isAllowedProviderMediaUrl("http://api.ltx.studio/video.mp4", "ltx_studio")).toBe(false);
  });

  it("rejects credentials, local hosts, raw IPs and nonstandard ports", () => {
    expect(isAllowedProviderMediaUrl("https://user:pass@api.ltx.studio/a.mp4", "ltx_studio")).toBe(
      false,
    );
    expect(isAllowedProviderMediaUrl("https://localhost/a.mp4", "ltx_studio")).toBe(false);
    expect(isAllowedProviderMediaUrl("https://127.0.0.1/a.mp4", "ltx_studio")).toBe(false);
    expect(isAllowedProviderMediaUrl("https://api.ltx.studio:8443/a.mp4", "ltx_studio")).toBe(
      false,
    );
  });

  it("supports explicit verified CDN host configuration", () => {
    process.env["STUDIO_MEDIA_ALLOWED_HOSTS"] = "media.example.com";
    expect(isAllowedProviderMediaUrl("https://cdn.media.example.com/a.mp4", "ltx_studio")).toBe(
      true,
    );
  });

  it("checks signatures rather than trusting a provider Content-Type header", () => {
    expect(
      hasValidMediaSignature(
        new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        "image/png",
      ),
    ).toBe(true);
    expect(hasValidMediaSignature(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), "image/jpeg")).toBe(
      true,
    );
    expect(
      hasValidMediaSignature(
        new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]),
        "image/webp",
      ),
    ).toBe(true);
    expect(
      hasValidMediaSignature(new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]), "video/mp4"),
    ).toBe(true);
    expect(hasValidMediaSignature(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3]), "video/webm")).toBe(
      true,
    );
    expect(hasValidMediaSignature(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), "video/mp4")).toBe(
      false,
    );
  });
});
