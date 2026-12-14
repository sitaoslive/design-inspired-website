import { describe, expect, it } from "vitest";
import { pictureComposition, verifyPictureMetadata } from "@/domain/social-video-master";
const url = "https://v3.fal.media/files/clip.mp4";
describe("Picture master", () => {
  it("makes an exact ordered timeline and refuses missing time", () => {
    const clips = [
      { startMs: 0, durationMs: 3000, url },
      { startMs: 3000, durationMs: 3000, url },
    ];
    expect(pictureComposition(clips, 6000).tracks[0]?.keyframes[1]?.timestamp).toBe(3000);
    expect(() => pictureComposition(clips, 7000)).toThrow();
    expect(() => pictureComposition([clips[0]!, { ...clips[1]!, startMs: 2000 }], 6000)).toThrow();
    expect(() =>
      pictureComposition([{ ...clips[0]!, url: "https://example.com/clip.mp4" }, clips[1]!], 6000),
    ).toThrow();
  });
  it("rejects bad duration, landscape and missing frames", () => {
    const media = {
      media_type: "video",
      content_type: "video/mp4",
      duration: 6,
      resolution: { width: 1080, height: 1920 },
      fps: 24,
      start_frame_url: url,
      end_frame_url: url,
    };
    expect(verifyPictureMetadata({ media }, 6000).duration).toBe(6);
    expect(() => verifyPictureMetadata({ media: { ...media, duration: 7 } }, 6000)).toThrow();
    expect(() =>
      verifyPictureMetadata(
        { media: { ...media, resolution: { width: 1920, height: 1080 } } },
        6000,
      ),
    ).toThrow();
    expect(() =>
      verifyPictureMetadata({ media: { ...media, start_frame_url: undefined } }, 6000),
    ).toThrow();
  });
});
