import { describe, expect, it } from "vitest";
import { soundComposition, verifyAudioDuration, audioResultUrl } from "@/domain/social-audio";
const url = "https://v3.fal.media/files/test.mp3";
describe("Soundtrack timeline", () => {
  it("preserves silence gaps and refuses overlapping or cut speech", () => {
    const input = {
      picture: url,
      music: url,
      durationMs: 6000,
      voices: [
        { timestamp: 0, duration: 2000, url },
        { timestamp: 3000, duration: 2000, url },
      ],
    };
    expect(soundComposition(input).tracks).toHaveLength(3);
    expect(() =>
      soundComposition({ ...input, voices: [{ timestamp: 5000, duration: 2000, url }] }),
    ).toThrow();
    expect(() =>
      soundComposition({
        ...input,
        voices: [
          { timestamp: 0, duration: 3000, url },
          { timestamp: 2000, duration: 1000, url },
        ],
      }),
    ).toThrow();
  });
  it("validates actual duration and trusted provider result", () => {
    const metadata = { media: { media_type: "audio", content_type: "audio/mpeg", duration: 2 } };
    expect(verifyAudioDuration(metadata, 1, 2500)).toBe(2000);
    expect(() => verifyAudioDuration(metadata, 1, 1500)).toThrow();
    expect(audioResultUrl({ audio: { url } })).toBe(url);
    expect(() => audioResultUrl({ audio: "https://example.com/test.mp3" })).toThrow();
  });
});
