import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readProviderRequestId, normalizeProviderObservation } from "@/domain/provider-observation";
import {
  generateElevenLabsSpeech,
  getIntegrationsHealth,
  getLtxGenerationStatus,
  runLtxStudioRender,
} from "@/services/external-adapters.server";

describe("Provider recovery evidence", () => {
  it("recognizes provider-specific request identifiers and rejects unsafe values", () => {
    expect(readProviderRequestId({ id: "request-123" })).toBe("request-123");
    expect(readProviderRequestId({ request_id: "fal-request_123" })).toBe("fal-request_123");
    expect(readProviderRequestId({ generation_id: "ltx:generation-123" })).toBe(
      "ltx:generation-123",
    );
    expect(readProviderRequestId({ id: "https://example.com" })).toBeNull();
  });
  it("does not claim completion without a result", () => {
    expect(normalizeProviderObservation({ status: "COMPLETED" }).state).toBe("unknown");
    expect(
      normalizeProviderObservation({ status: "COMPLETED", video_url: "http://example.com" }).state,
    ).toBe("unknown");
  });
  it("recognizes a retrieved result without releasing budget", () => {
    expect(
      normalizeProviderObservation(
        { status: "COMPLETED" },
        { images: [{ url: "https://example.com/image.png" }] },
      ).state,
    ).toBe("result_available");
  });
});

describe("LTX v2 and ElevenLabs adapters (mocked)", () => {
  beforeEach(() => {
    vi.stubEnv("LTX_STUDIO_API_KEY", "test-only");
    vi.stubEnv("LTX_STUDIO_ENDPOINT", "https://api.ltx.io/v2/text-to-video");
    vi.stubEnv("ELEVENLABS_API_KEY", "test-only");
    vi.stubEnv("ELEVENLABS_VOICE_ID", "test-voice");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("submits a bounded LTX preview to the official asynchronous endpoint", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ id: "job-1" }, { status: 202 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      runLtxStudioRender({
        prompt: "Test prompt",
        aspect_ratio: "9:16",
        idempotency_key: "stable-job-1",
      }),
    ).resolves.toEqual({ id: "job-1" });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.ltx.io/v2/text-to-video",
      expect.objectContaining({
        method: "POST",
        redirect: "error",
        headers: expect.objectContaining({
          Authorization: "Bearer test-only",
          "Idempotency-Key": "stable-job-1",
        }),
        body: JSON.stringify({
          prompt: "Test prompt",
          model: "ltx-2-5-fast",
          duration: 8,
          resolution: "1080x1920",
          fps: 24,
          generate_audio: true,
        }),
      }),
    );
  });

  it("fails closed for invalid endpoint, duration or aspect ratio before a provider call", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(runLtxStudioRender({ prompt: "test", duration: 60 })).rejects.toThrow();
    await expect(
      runLtxStudioRender({ prompt: "test", aspect_ratio: "__proto__" }),
    ).rejects.toThrow();
    vi.stubEnv("LTX_STUDIO_ENDPOINT", "https://example.com/v2/text-to-video");
    await expect(runLtxStudioRender({ prompt: "test" })).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(getIntegrationsHealth().find((i) => i.provider === "ltx_studio")).toMatchObject({
      configured: false,
      missingEnv: ["LTX_STUDIO_ENDPOINT"],
    });
  });

  it("reads nested completed LTX output while preserving the existing observation contract", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          Response.json({
            status: "completed",
            result: { video_url: "https://example.com/a.mp4" },
          }),
        ),
    );
    const result = await getLtxGenerationStatus("job-1");
    expect(normalizeProviderObservation(result)).toMatchObject({
      state: "result_available",
      resultUrl: "https://example.com/a.mp4",
    });
  });

  it("does not expose a result for pending or insecure media URLs", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ status: "pending", result: { video_url: "https://example.com/a.mp4" } }),
      )
      .mockResolvedValueOnce(
        Response.json({ status: "completed", result: { video_url: "http://example.com/a.mp4" } }),
      );
    vi.stubGlobal("fetch", fetchMock);
    expect(normalizeProviderObservation(await getLtxGenerationStatus("job-1")).state).toBe(
      "pending",
    );
    expect(normalizeProviderObservation(await getLtxGenerationStatus("job-1")).state).toBe(
      "unknown",
    );
  });

  it("requests audio only from ElevenLabs and validates the returned content type", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "audio/mpeg" } }),
      )
      .mockResolvedValueOnce(Response.json({ invalid: true }));
    vi.stubGlobal("fetch", fetchMock);
    expect((await generateElevenLabsSpeech("Voiceover preview")).byteLength).toBe(3);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.elevenlabs.io/v1/text-to-speech/test-voice?output_format=mp3_44100_128",
      expect.objectContaining({
        method: "POST",
        redirect: "error",
        headers: expect.objectContaining({ "xi-api-key": "test-only" }),
      }),
    );
    await expect(generateElevenLabsSpeech("Voiceover preview")).rejects.toThrow(
      "Invalid ElevenLabs audio response",
    );
    await expect(generateElevenLabsSpeech("x".repeat(1501))).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
