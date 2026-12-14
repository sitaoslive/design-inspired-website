import { drawAnimatedTypography } from "./animated-typography";
import {
  defaultTypography,
  validateTextCues,
  type TextCue,
  type TypographyStyle,
} from "@/domain/animated-typography";
import {
  assemblySize,
  fitClip,
  validateAssemblyFiles,
  MAX_ASSEMBLY_SECONDS,
} from "@/domain/cinema-assembly";
export function supportedAssemblyMime(preferMp4 = false) {
  if (
    typeof MediaRecorder === "undefined" ||
    typeof AudioContext === "undefined" ||
    typeof HTMLCanvasElement === "undefined" ||
    !HTMLCanvasElement.prototype.captureStream
  )
    return null;
  return (
    [
      ...(preferMp4 ? ["video/mp4"] : []),
      "video/webm;codecs=vp9,opus",
      "video/webm;codecs=vp8,opus",
      "video/webm",
    ].find((m) => MediaRecorder.isTypeSupported(m)) ?? null
  );
}
function eventOnce(
  target: EventTarget,
  name: string,
  signal: AbortSignal,
  timeout = 15000,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      target.removeEventListener(name, success);
      target.removeEventListener("error", failure);
      signal.removeEventListener("abort", abort);
    };
    const success = () => {
      cleanup();
      resolve();
    };
    const failure = () => {
      cleanup();
      reject(new Error("A clip could not be decoded or recorded."));
    };
    const abort = () => {
      cleanup();
      reject(new Error("Assembly cancelled."));
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("Media operation timed out."));
    }, timeout);
    target.addEventListener(name, success, { once: true });
    target.addEventListener("error", failure, { once: true });
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
  });
}
/** Real-time local re-encoding. No upload, provider call or server-side transcoder. */
export async function assembleCinemaClips(
  files: File[],
  aspectRatio: string,
  parentSignal: AbortSignal,
  onProgress: (progress: string) => void,
  social?: {
    durations: number[];
    overlays: string[];
    soundtrack?: File | undefined;
    typography?: TypographyStyle;
    preserveSourceAudio?: boolean;
    masterCues?: TextCue[];
  },
): Promise<Blob> {
  validateAssemblyFiles(files);
  if (
    social &&
    (aspectRatio !== "9:16" ||
      social.durations.length !== files.length ||
      social.overlays.length !== files.length ||
      social.durations.some((d) => !Number.isFinite(d) || d <= 0))
  )
    throw new Error("Invalid social edit specification");
  if (social?.masterCues) {
    if (files.length !== 1) throw new Error("A master edit accepts one finished source video");
    validateTextCues(social.masterCues, Math.round(social.durations[0]! * 1000));
  }
  const mime = supportedAssemblyMime(!!social);
  if (!mime)
    throw new Error(
      "Local WebM export is not supported in this browser. Use a compatible desktop browser.",
    );
  if (parentSignal.aborted) throw new Error("Assembly cancelled.");
  const controller = new AbortController(),
    signal = controller.signal;
  const size = social ? { width: 1080, height: 1920 } : assemblySize(aspectRatio),
    canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not create video canvas");
  const audio = new AudioContext();
  const video = document.createElement("video");
  video.playsInline = true;
  video.preload = "auto";
  const urls: string[] = [];
  const soundtrack = social?.soundtrack ? document.createElement("audio") : null;
  let soundtrackUrl: string | null = null;
  let activeOverlay = "";
  let activeDuration = 0;
  let drawFailure: Error | undefined;
  let canvasStream: MediaStream | undefined,
    combined: MediaStream | undefined,
    recorder: MediaRecorder | undefined,
    frame = 0;
  const draw = () => {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, size.width, size.height);
    if (video.readyState >= 2 && video.videoWidth && video.videoHeight) {
      const r = fitClip(video.videoWidth, video.videoHeight, size.width, size.height);
      ctx.drawImage(video, r.x, r.y, r.width, r.height);
    }
    if (social && activeDuration > 0 && (activeOverlay || social.masterCues)) {
      try {
        drawAnimatedTypography(
          ctx,
          social.masterCues ?? [{ startMs: 0, endMs: activeDuration * 1000, text: activeOverlay }],
          (video.currentTime / video.playbackRate) * 1000,
          social.typography ?? defaultTypography,
        );
      } catch (cause) {
        drawFailure = cause instanceof Error ? cause : new Error("Typography rendering failed");
        controller.abort();
        return;
      }
    }
    frame = requestAnimationFrame(draw);
  };
  const load = async (url: string) => {
    video.pause();
    const ready = eventOnce(video, "loadedmetadata", signal);
    video.src = url;
    video.load();
    await ready;
    if (
      !Number.isFinite(video.duration) ||
      video.duration <= 0 ||
      video.videoWidth <= 0 ||
      video.videoHeight <= 0
    )
      throw new Error("Unsupported video clip.");
  };
  const stopOnHidden = () => {
    if (document.visibilityState !== "visible") controller.abort();
  };
  const onParentAbort = () => controller.abort();
  parentSignal.addEventListener("abort", onParentAbort, { once: true });
  try {
    if (social)
      await document.fonts.load("800 70px " + (social.typography ?? defaultTypography).font);
    await audio.resume();
    if (audio.state !== "running") throw new Error("Audio permission unavailable.");
    for (const f of files) urls.push(URL.createObjectURL(f));
    let duration = 0;
    for (const [i, url] of urls.entries()) {
      onProgress("Checking clip " + (i + 1) + " of " + urls.length);
      await load(url);
      const target = social?.durations[i] ?? video.duration;
      const rate = video.duration / target;
      if (social?.masterCues && Math.abs(video.duration - target) > 0.2)
        throw new Error("Master duration differs from the approved timeline");
      if (
        social &&
        (rate < 0.5 ||
          rate > 3 ||
          video.videoWidth / video.videoHeight < 0.53 ||
          video.videoWidth / video.videoHeight > 0.6)
      )
        throw new Error(
          "Clip " +
            (i + 1) +
            " needs a native portrait edit; retiming or crop exceeds safe limits.",
        );
      if (social && (video.videoWidth < 1080 || video.videoHeight < 1920))
        throw new Error("Clip " + (i + 1) + " is below 1080p portrait resolution.");
      duration += target;
      if (duration > MAX_ASSEMBLY_SECONDS)
        throw new Error("Combined duration exceeds two minutes.");
    }
    await load(urls[0]!);
    const source = audio.createMediaElementSource(video),
      destination = audio.createMediaStreamDestination();
    if (!social || social.preserveSourceAudio) source.connect(destination);
    if (soundtrack && social?.soundtrack) {
      if (!social.soundtrack.type.startsWith("audio/") || social.soundtrack.size > 30 * 1024 * 1024)
        throw new Error("Choose an approved audio file under 30 MB");
      soundtrackUrl = URL.createObjectURL(social.soundtrack);
      const ready = eventOnce(soundtrack, "loadedmetadata", signal);
      soundtrack.src = soundtrackUrl;
      soundtrack.load();
      await ready;
      if (!Number.isFinite(soundtrack.duration) || soundtrack.duration < duration - 0.25)
        throw new Error("Master audio must cover the complete edit");
      audio.createMediaElementSource(soundtrack).connect(destination);
    }
    canvasStream = canvas.captureStream(30);
    combined = new MediaStream([
      ...canvasStream.getVideoTracks(),
      ...destination.stream.getAudioTracks(),
    ]);
    recorder = new MediaRecorder(combined, {
      mimeType: mime,
      videoBitsPerSecond: social ? 10000000 : 4500000,
      audioBitsPerSecond: 128000,
    });
    const chunks: Blob[] = [];
    recorder.addEventListener("dataavailable", (e) => {
      if (e.data.size) chunks.push(e.data);
    });
    document.addEventListener("visibilitychange", stopOnHidden);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, size.width, size.height);
    draw();
    activeOverlay = social?.overlays[0] ?? "";
    activeDuration = social?.durations[0] ?? 0;
    recorder.start(1000);
    if (soundtrack) await soundtrack.play();
    for (const [i, url] of urls.entries()) {
      if (signal.aborted || document.visibilityState !== "visible")
        throw new Error("Assembly interrupted. Keep the export page visible.");
      if (i > 0) {
        const paused = eventOnce(recorder, "pause", signal);
        recorder.pause();
        soundtrack?.pause();
        await paused;
        await load(url);
        const resumed = eventOnce(recorder, "resume", signal);
        activeOverlay = social?.overlays[i] ?? "";
        activeDuration = social?.durations[i] ?? 0;
        recorder.resume();
        await resumed;
        if (soundtrack) await soundtrack.play();
      }
      onProgress("Encoding clip " + (i + 1) + " of " + urls.length + " (keep this tab open)");
      video.playbackRate = social ? video.duration / social.durations[i]! : 1;
      const ended = eventOnce(
        video,
        "ended",
        signal,
        Math.ceil((social?.durations[i] ?? video.duration) * 1000) + 20000,
      );
      try {
        await video.play();
      } catch (err) {
        void ended.catch(() => {});
        throw err;
      }
      await ended;
      if (drawFailure) throw drawFailure;
    }
    const stopped = eventOnce(recorder, "stop", signal);
    recorder.stop();
    await stopped;
    const blob = new Blob(chunks, {
      type: mime.startsWith("video/mp4") ? "video/mp4" : "video/webm",
    });
    if (!blob.size) throw new Error("No video was recorded.");
    return blob;
  } catch (cause) {
    throw drawFailure ?? cause;
  } finally {
    parentSignal.removeEventListener("abort", onParentAbort);
    document.removeEventListener("visibilitychange", stopOnHidden);
    soundtrack?.pause();
    if (soundtrackUrl) URL.revokeObjectURL(soundtrackUrl);
    video.pause();
    video.removeAttribute("src");
    video.load();
    cancelAnimationFrame(frame);
    if (recorder && recorder.state !== "inactive") recorder.stop();
    combined?.getTracks().forEach((t) => t.stop());
    canvasStream?.getTracks().forEach((t) => t.stop());
    await audio.close().catch(() => undefined);
    urls.forEach((url) => URL.revokeObjectURL(url));
  }
}
