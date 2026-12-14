import {
  assemblySize,
  fitClip,
  validateAssemblyFiles,
  MAX_ASSEMBLY_SECONDS,
} from "@/domain/cinema-assembly";
export function supportedAssemblyMime() {
  if (
    typeof MediaRecorder === "undefined" ||
    typeof AudioContext === "undefined" ||
    typeof HTMLCanvasElement === "undefined" ||
    !HTMLCanvasElement.prototype.captureStream
  )
    return null;
  return (
    ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find((m) =>
      MediaRecorder.isTypeSupported(m),
    ) ?? null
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
): Promise<Blob> {
  validateAssemblyFiles(files);
  const mime = supportedAssemblyMime();
  if (!mime)
    throw new Error(
      "Local WebM export is not supported in this browser. Use a compatible desktop browser.",
    );
  if (parentSignal.aborted) throw new Error("Assembly cancelled.");
  const controller = new AbortController(),
    signal = controller.signal;
  const size = assemblySize(aspectRatio),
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
    await audio.resume();
    if (audio.state !== "running") throw new Error("Audio permission unavailable.");
    for (const f of files) urls.push(URL.createObjectURL(f));
    let duration = 0;
    for (const [i, url] of urls.entries()) {
      onProgress("Checking clip " + (i + 1) + " of " + urls.length);
      await load(url);
      duration += video.duration;
      if (duration > MAX_ASSEMBLY_SECONDS)
        throw new Error("Combined duration exceeds two minutes.");
    }
    await load(urls[0]!);
    const source = audio.createMediaElementSource(video),
      destination = audio.createMediaStreamDestination();
    source.connect(destination);
    canvasStream = canvas.captureStream(30);
    combined = new MediaStream([
      ...canvasStream.getVideoTracks(),
      ...destination.stream.getAudioTracks(),
    ]);
    recorder = new MediaRecorder(combined, {
      mimeType: mime,
      videoBitsPerSecond: 4500000,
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
    recorder.start(1000);
    for (const [i, url] of urls.entries()) {
      if (signal.aborted || document.visibilityState !== "visible")
        throw new Error("Assembly interrupted. Keep the export page visible.");
      if (i > 0) {
        const paused = eventOnce(recorder, "pause", signal);
        recorder.pause();
        await paused;
        await load(url);
        const resumed = eventOnce(recorder, "resume", signal);
        recorder.resume();
        await resumed;
      }
      onProgress("Encoding clip " + (i + 1) + " of " + urls.length + " (keep this tab open)");
      const ended = eventOnce(video, "ended", signal, Math.ceil(video.duration * 1000) + 20000);
      try {
        await video.play();
      } catch (err) {
        void ended.catch(() => {});
        throw err;
      }
      await ended;
    }
    const stopped = eventOnce(recorder, "stop", signal);
    recorder.stop();
    await stopped;
    const blob = new Blob(chunks, { type: "video/webm" });
    if (!blob.size) throw new Error("No video was recorded.");
    return blob;
  } finally {
    parentSignal.removeEventListener("abort", onParentAbort);
    document.removeEventListener("visibilitychange", stopOnHidden);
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
