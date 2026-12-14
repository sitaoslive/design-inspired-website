import { useState } from "react";
import { socialImageUnits } from "@/domain/social-image-render";
import { socialMotionUnits } from "@/domain/social-motion";
import type { SocialPackage } from "@/domain/social-production";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import { queueSocialProductionFn } from "@/lib/social-production-worker.functions";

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
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const images = socialImageUnits(asset).length;
  const motion = socialMotionUnits(asset).length;
  const total = images * imageCredits + motion * videoCredits;
  return (
    <details className="rounded-xl border border-border p-3 text-sm">
      <summary className="font-semibold cursor-pointer">
        Unattended production batch · owner only
      </summary>
      <p className="mt-2">
        {images} image/keyframe jobs · {motion} motion jobs · up to {total} studio credits. Visual
        QA uses the configured shared cash budget. Stops on failed QA or ambiguous provider
        response; does not publish or assemble final media.
      </p>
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
              data: { assetId, revision, assetIndex, maxCredits: total, confirmed: true },
              headers: await getConsoleAuthHeaders(),
            });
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
      {message && (
        <p role="status" className="mt-2 break-all">
          {message}
        </p>
      )}
    </details>
  );
}
