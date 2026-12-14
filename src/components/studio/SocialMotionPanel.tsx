import { useState } from "react";
import { socialMotionUnits } from "@/domain/social-motion";
import type { SocialPackage } from "@/domain/social-production";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import { renderSocialMotionFn, readSocialMotionJobFn } from "@/lib/social-motion.functions";

type Job = { id: string; status: string; mediaUrl: string | null };
export function SocialMotionPanel({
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
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const units = socialMotionUnits(asset);
  if (!units.length) return null;
  return (
    <details className="rounded-xl border border-border p-4 text-sm">
      <summary className="cursor-pointer font-semibold">
        Produce cinematic motion from approved keyframes
      </summary>
      <p className="mt-2 text-muted-foreground">
        Generate both keyframes first. LTX produces silent portrait 1080p clips, then the editing
        stage fits them to the planned timing. Review every clip before assembly.
      </p>
      <label className="flex gap-2 mt-3">
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(e) => setConfirmed(e.target.checked)}
        />
        I reviewed the generated start and end frames and authorize the stated credit cost per
        scene.
      </label>
      {units.map((unit) => {
        const job = jobs[unit.id];
        return (
          <div key={unit.id} className="mt-3 rounded-lg border border-border p-3">
            <p className="font-semibold">
              {unit.id} · {unit.renderSeconds ?? "unsupported"}s render → {unit.editSeconds}s edit
            </p>
            <p className="text-xs text-muted-foreground">
              {unit.startFrameKey} → {unit.endFrameKey}
            </p>
            <button
              type="button"
              className="mt-2 rounded-lg border border-primary px-3 py-2 disabled:opacity-50"
              disabled={
                busy !== null ||
                (!job && (!confirmed || credits <= 0 || unit.renderSeconds === null))
              }
              onClick={async () => {
                setBusy(unit.id);
                setError("");
                try {
                  const headers = await getConsoleAuthHeaders();
                  const result = job
                    ? await readSocialMotionJobFn({ data: { id: job.id }, headers })
                    : await renderSocialMotionFn({
                        data: {
                          assetId,
                          revision,
                          assetIndex: index,
                          sceneKey: unit.id,
                          expectedCredits: credits,
                          confirmedFrames: true,
                        },
                        headers,
                      });
                  setJobs((prev) => ({ ...prev, [unit.id]: result }));
                } catch (e) {
                  setError(e instanceof Error ? e.message : "Motion request failed");
                } finally {
                  setBusy(null);
                }
              }}
            >
              {busy === unit.id
                ? "Checking…"
                : job
                  ? "Check motion job"
                  : "Generate or recover · " + credits + " credits"}
            </button>
            {job && <p className="mt-2 text-xs">{job.status}</p>}
            {job?.mediaUrl && (
              <a
                className="block text-primary underline"
                href={job.mediaUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                Open clip for review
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
