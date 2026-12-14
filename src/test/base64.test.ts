import { describe, expect, it } from "vitest";
import { decodeBase64, encodeBase64, hasBytePrefix, readAscii } from "@/lib/base64.server";

describe("worker-safe base64 helpers", () => {
  it("round-trips data larger than a single encoding chunk", () => {
    const original = Uint8Array.from({ length: 0x9000 }, (_, index) => index % 256);
    const encoded = encodeBase64(original);

    expect(decodeBase64(encoded, original.length)).toEqual(original);
  });

  it("rejects empty, malformed, and oversized payloads", () => {
    expect(() => decodeBase64("", 1024)).toThrow();
    expect(() => decodeBase64("not base64", 1024)).toThrow();
    expect(() => decodeBase64("AAAA", 2)).toThrow();
    expect(() => decodeBase64("AA==", 0)).toThrow();
  });

  it("checks binary file signatures without Node Buffer", () => {
    const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
    expect(hasBytePrefix(png, [137, 80, 78, 71, 13, 10, 26, 10])).toBe(true);
    expect(hasBytePrefix(png, [137, 80, 78, 71, 0])).toBe(false);
    expect(readAscii(new TextEncoder().encode("RIFFWEBP"), 0, 4)).toBe("RIFF");
  });
});
