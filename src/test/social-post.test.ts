import { describe, expect, it } from "vitest";
import { approvedMediaUrl } from "@/domain/social-post";
describe("Social media authority", () => {
  it("accepts only an approved HTTPS versioned MP4 path on the configured origin", () => {
    expect(
      approvedMediaUrl(
        "https://media.example.com/approved/campaign/v1.mp4",
        "https://media.example.com",
      ),
    ).not.toBeNull();
    for (const url of [
      "http://media.example.com/approved/x.mp4",
      "https://evil.example.com/approved/x.mp4",
      "https://media.example.com/other/x.mp4",
      "https://media.example.com/approved/x.mp4?token=secret",
      "https://media.example.com/approved/../private/x.mp4",
    ]) {
      expect(approvedMediaUrl(url, "https://media.example.com")).toBeNull();
    }
  });
});
