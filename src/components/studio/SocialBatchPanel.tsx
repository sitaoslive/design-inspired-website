import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { socialImageUnits } from "@/domain/social-image-render";
import { socialMotionUnits } from "@/domain/social-motion";
import type { SocialPackage } from "@/domain/social-production";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  queueSocialProductionFn,
  readSocialProductionBatchFn,
} from "@/lib/social-production-worker.functions";

export function SocialBatchPanel({
  asset,
  assetId,
  revision,
  assetIndex,
  imageCredits,
  videoCredits,
}: {
  asset: SocialPackage["assets"][number];
  assetId: string;
  revision: number;
  assetIndex: number;
  imageCredits: number;
  videoCredits: number;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const [allowCorrection, setAllowCorrection] = useState(false);
  const [assemblePicture, setAssemblePicture] = useState(false);
  const [finishAudio, setFinishAudio] = useState(false);
  const [batchId, setBatchId] = useState<string>();
  const progress = useQuery({
    queryKey: ["social-production-batch", batchId],
    enabled: Boolean(batchId),
    queryFn: async () =>
      readSocialProductionBatchFn({
        data: { id: batchId! },
        headers: await getConsoleAuthHeaders(),
      }),
    refetchInterval: 15000,
    retry: false,
  });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const images = socialImageUnits(asset).length;
  const motion = socialMotionUnits(asset).length;
  const total = (images + (allowCorrection ? 1 : 0)) * imageCredits + motion * videoCredits;
  return (
    <details className="rounded-xl border border-border p-3 text-sm">
      <summary className="font-semibold cursor-pointer">
        Unattended production batch · owner only
      </summary>
      <p className="mt-2">
        {images} image/keyframe jobs · {motion} motion jobs · up to {total} studio credits. Visual
        QA uses the configured shared cash budget. Stops on failed QA or ambiguous provider
        response. Optional picture assembly adds configured cash-budgeted editing and frame
        inspection. Optional soundtrack adds voiceover and original music. No automatic publishing
        or typography.
      </p>
      {motion > 0 && (
        <label className="flex gap-2 mt-2">
          <input
            type="checkbox"
            checked={assemblePicture}
            onChange={(e) => {
              setAssemblePicture(e.target.checked);
              if (!e.target.checked) setFinishAudio(false);
              setConfirmed(false);
            }}
          />
          Automatically assemble a silent picture cut and inspect actual first, middle and last
          frames (additional configured cash cost).
        </label>
      )}
      {assemblePicture && (
        <label className="flex gap-2 mt-2">
          <input
            type="checkbox"
            checked={finishAudio}
            onChange={(e) => {
              setFinishAudio(e.target.checked);
              setConfirmed(false);
            }}
          />
          Generate synchronized narration and music with approved voice and commercial rights
          (additional configured cash cost).
        </label>
      )}
      <label className="flex gap-2 mt-2">
        <input
          type="checkbox"
          checked={allowCorrection}
          onChange={(e) => {
            setAllowCorrection(e.target.checked);
            setConfirmed(false);
          }}
        />
        Authorize one extra image regeneration and visual recheck when a concrete defect is
        detected. Uncertain identity still stops production.
      </label>
      <label className="flex gap-2 mt-2">
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(e) => setConfirmed(e.target.checked)}
        />
        Authorize production within the displayed credit maximum and configured cash caps.
      </label>
      <button
        type="button"
        disabled={!confirmed || busy || total <= 0}
        className="mt-2 rounded-lg border px-3 py-2 disabled:opacity-50"
        onClick={async () => {
          setBusy(true);
          setMessage("");
          try {
            const result = await queueSocialProductionFn({
              data: {
                assetId,
                revision,
                assetIndex,
                maxCredits: total,
                assemblePicture,
                finishAudio,
                allowCorrection,
                confirmed: true,
              },
              headers: await getConsoleAuthHeaders(),
            });
            setBatchId(result.id);
            setMessage((result.existing ? "Existing batch: " : "Queued batch: ") + result.id);
          } catch (e) {
            setMessage(e instanceof Error ? e.message : "Queue unavailable");
          } finally {
            setBusy(false);
          }
        }}
      >
        Authorize batch
      </button>
      {progress.data && (
        <div className="mt-2 space-y-1">
          <p>
            {progress.data.status} · {progress.data.phase} · step{" "}
            {progress.data.phase === "assemble"
              ? progress.data.pictureStep + 1
              : progress.data.phase === "audio"
                ? progress.data.audioStep + 1
                : progress.data.cursor + 1}
          </p>
          <p>
            Corrected images: {progress.data.correctedFrames} · remaining correction allowance:{" "}
            {progress.data.correctionsRemaining}
          </p>
          {progress.data.corrected.map(
            (r) =>
              r.url && (
                <a
                  key={r.key}
                  href={r.url}
                  target="_blank"
                  rel="noreferrer"
                  className="block text-primary underline"
                >
                  Review regenerated candidate · {r.key}
                </a>
              ),
          )}
          {progress.data.error && <p role="alert">{progress.data.error}</p>}
          {progress.data.pictureUrl && (
            <a
              href={progress.data.pictureUrl}
              target="_blank"
              rel="noreferrer"
              className="text-primary underline"
            >
              {progress.data.finishAudio
                ? "Review audiovisual candidate (not ready to publish)"
                : "Review silent picture master (not ready to publish)"}
            </a>
          )}
        </div>
      )}
      {progress.isError && <p role="alert">Production progress unavailable.</p>}
      {message && (
        <p role="status" className="mt-2 break-all">
          {message}
        </p>
      )}
    </details>
  );
}
