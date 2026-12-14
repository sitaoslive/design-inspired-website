import { inspectOwnedRenderedImageFn } from "@/lib/rendered-quality.functions";
import { useState } from "react";
import { socialImageUnits } from "@/domain/social-image-render";
import type { SocialPackage } from "@/domain/social-production";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import { renderSocialImageFn, readSocialImageJobFn } from "@/lib/social-image-render.functions";

type Job = { id: string; status: string; mediaUrl: string | null };
export function SocialImageRenderPanel({
  asset,
  assetId,
  revision,
  index,
  credits,
}: {
  asset: SocialPackage["assets"][number];
  assetId: string;
  revision: number;
  index: number;
  credits: number;
}) {
  const [jobs, setJobs] = useState<Record<string, Job>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [reviews, setReviews] = useState<
    Record<string, Awaited<ReturnType<typeof inspectOwnedRenderedImageFn>>>
  >({});
  return (
    <details className="rounded-xl border border-border p-4 text-sm">
      <summary className="cursor-pointer font-semibold">
        Produce approved visuals and keyframes
      </summary>
      <p className="mt-2 text-muted-foreground">
        One paid image per selected unit; each shared match-cut frame is generated only once.
        Generated visuals require actual review. Media provider must be enabled by the
        administrator.
      </p>
      {socialImageUnits(asset).map((unit) => {
        const job = jobs[unit.key];
        return (
          <div key={unit.key} className="mt-3 rounded-lg border border-border p-3">
            <p className="font-semibold">
              {unit.key} · {unit.width}×{unit.height}
            </p>
            <details className="text-xs">
              <summary>Production prompt</summary>
              <p className="whitespace-pre-wrap">{unit.prompt}</p>
            </details>
            <button
              type="button"
              className="mt-2 rounded-lg border border-primary px-3 py-2 disabled:opacity-50"
              disabled={busy !== null || credits <= 0}
              onClick={async () => {
                setBusy(unit.key);
                setError("");
                try {
                  const headers = await getConsoleAuthHeaders();
                  const result = job
                    ? await readSocialImageJobFn({ data: { id: job.id }, headers })
                    : await renderSocialImageFn({
                        data: {
                          assetId,
                          revision,
                          assetIndex: index,
                          unitKey: unit.key,
                          expectedCredits: credits,
                        },
                        headers,
                      });
                  setJobs((prev) => ({ ...prev, [unit.key]: result }));
                } catch (e) {
                  setError(e instanceof Error ? e.message : "Render request failed");
                } finally {
                  setBusy(null);
                }
              }}
            >
              {busy === unit.key
                ? "Checking…"
                : job
                  ? "Check existing job"
                  : "Generate or recover · " + credits + " credits"}
            </button>
            {job && <p className="mt-1 text-xs">{job.status}</p>}
            {job?.mediaUrl && (
              <button
                type="button"
                className="mt-2 rounded-lg border border-border px-3 py-2"
                disabled={busy !== null}
                onClick={async () => {
                  setBusy(unit.key);
                  setError("");
                  try {
                    const result = await inspectOwnedRenderedImageFn({
                      data: { renderId: job.id },
                      headers: await getConsoleAuthHeaders(),
                    });
                    setReviews((prev) => ({ ...prev, [unit.key]: result }));
                  } catch (e) {
                    setError(e instanceof Error ? e.message : "Inspection failed");
                  } finally {
                    setBusy(null);
                  }
                }}
              >
                Inspect actual image · AI quality review
              </button>
            )}
            {reviews[unit.key] && (
              <div className="mt-2 rounded-lg border border-border p-3">
                <p>
                  {reviews[unit.key]?.score}/100 · {reviews[unit.key]?.disposition}
                </p>
                <p>{reviews[unit.key]?.report.correction}</p>
                <details>
                  <summary>Full observations</summary>
                  <pre className="whitespace-pre-wrap text-xs">
                    {JSON.stringify(reviews[unit.key]?.report, null, 2)}
                  </pre>
                </details>
              </div>
            )}
            {job?.mediaUrl && (
              <a
                className="mt-1 block text-primary underline"
                href={job.mediaUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                Open generated visual for review
              </a>
            )}
          </div>
        );
      })}
      {error && (
        <p role="alert" className="mt-2 text-destructive">
          {error}
        </p>
      )}
    </details>
  );
}
