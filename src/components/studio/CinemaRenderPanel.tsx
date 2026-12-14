import { useVisiblePoll } from "@/lib/use-visible-poll";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  listCinemaRendersFn,
  submitCinemaRenderFn,
  checkCinemaRenderFn,
} from "@/lib/studios.functions";
import type { CinemaScene } from "@/domain/cinema-plan";
export function CinemaRenderPanel({
  bibleId,
  revision,
  scenes,
}: {
  bibleId: string;
  revision: number;
  scenes: CinemaScene[];
}) {
  const qc = useQueryClient(),
    key = ["cinema-renders", bibleId];
  const [confirm, setConfirm] = useState<number | null>(null);
  const [autoCheck, setAutoCheck] = useState(false);
  const query = useQuery({
    queryKey: key,
    queryFn: async () =>
      listCinemaRendersFn({ headers: await getConsoleAuthHeaders(), data: { bibleId } }),
  });
  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: key }),
      qc.invalidateQueries({ queryKey: ["customer-workspace-extras"] }),
    ]);
  };
  const submit = useMutation({
    mutationFn: async (sceneNumber: number) =>
      submitCinemaRenderFn({
        headers: await getConsoleAuthHeaders(),
        data: { bibleId, sceneNumber, revision, expectedCredits: query.data?.renderCredits ?? 0 },
      }),
    onSettled: async () => {
      setConfirm(null);
      await refresh();
    },
  });
  const poll = useMutation({
    mutationFn: async (jobId: string) =>
      checkCinemaRenderFn({ headers: await getConsoleAuthHeaders(), data: { jobId } }),
    onSettled: refresh,
  });
  const pending = query.data?.jobs.find((j) => j.canPoll);
  useVisiblePoll(
    autoCheck && !!pending,
    async () => {
      if (pending && !poll.isPending && !submit.isPending) await poll.mutateAsync(pending.id);
    },
    () => setAutoCheck(false),
  );
  return (
    <section className="rounded-xl border border-border bg-background p-4 space-y-3">
      <h3 className="font-semibold">Render approved scenes</h3>
      <p className="text-xs text-muted-foreground">
        Each submitted scene version costs {query.data?.renderCredits ?? "—"} credits. The provider
        receives the saved shot prompt and aspect ratio; planned duration and continuity are not
        guaranteed. Checking a saved result does not submit another generation.
      </p>
      {pending && (
        <label className="flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={autoCheck}
            onChange={(e) => setAutoCheck(e.target.checked)}
          />
          Automatically check saved renders every 30 seconds while this page is visible
        </label>
      )}
      {query.isPending && <p role="status">Loading render history…</p>}
      {query.isError && (
        <p role="alert" className="text-destructive">
          {query.error.message}
        </p>
      )}
      {query.data && !query.data.configured && (
        <p className="text-sm text-muted-foreground">
          LTX render configuration required. Storyboard editing remains available.
        </p>
      )}
      {scenes.map((scene) => {
        const jobs = query.data?.jobs.filter((j) => j.sceneNumber === scene.sceneNumber) ?? [];
        const current = jobs.find((j) => j.matchesCurrent);
        return (
          <div key={scene.sceneNumber} className="border-t border-border pt-3 space-y-2">
            <p className="font-semibold text-sm">
              {scene.sceneNumber}. {scene.title}
            </p>
            {jobs.map((j) => (
              <div key={j.id} className="rounded-lg border border-border p-2 text-xs">
                <p>
                  Plan v{j.revision}
                  {j.matchesCurrent ? " · Current shot" : ""} ·{" "}
                  {j.status === "running"
                    ? j.canPoll
                      ? "Submitted"
                      : "Needs reconciliation"
                    : j.status}{" "}
                  · {j.credits} credits
                </p>
                {j.error && <p className="text-destructive">{j.error}</p>}
                {j.url && (
                  <a
                    href={j.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary underline"
                  >
                    Open rendered clip (provider link may expire)
                  </a>
                )}
                {j.canPoll && (
                  <button
                    type="button"
                    disabled={poll.isPending}
                    onClick={() => poll.mutate(j.id)}
                    className="block text-primary underline mt-1"
                  >
                    Check render
                  </button>
                )}
              </div>
            ))}
            {scene.status === "approved" && !current && query.data?.configured && (
              <>
                <button
                  type="button"
                  disabled={submit.isPending}
                  onClick={() => setConfirm(scene.sceneNumber)}
                  className="rounded-full border border-primary px-3 py-1.5 text-xs text-primary"
                >
                  Render scene · {query.data.renderCredits} credits
                </button>
                {confirm === scene.sceneNumber && (
                  <div className="space-y-2 text-xs">
                    <p>
                      Submit this saved version to LTX and reserve {query.data.renderCredits}{" "}
                      credits?
                    </p>
                    <button
                      type="button"
                      disabled={submit.isPending}
                      onClick={() => submit.mutate(scene.sceneNumber)}
                      className="rounded-full bg-primary px-3 py-1.5 text-primary-foreground"
                    >
                      Confirm render
                    </button>
                    <button
                      type="button"
                      disabled={submit.isPending}
                      onClick={() => setConfirm(null)}
                      className="ml-2 underline"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        );
      })}
      {submit.isError && (
        <p role="alert" className="text-destructive text-xs">
          {submit.error.message}
        </p>
      )}
      {poll.isError && (
        <p role="alert" className="text-destructive text-xs">
          {poll.error.message}
        </p>
      )}
      {poll.data && (
        <p role="status" className="text-xs">
          Provider status: {poll.data.providerStatus}
        </p>
      )}
    </section>
  );
}
