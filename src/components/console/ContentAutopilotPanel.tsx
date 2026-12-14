import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import { ContentPublicationHandoff } from "./ContentPublicationHandoff";
import {
  listDailyContentFn,
  prepareDailyContentFn,
  requestDailyRenderFn,
} from "@/lib/content-autopilot.functions";

export function ContentAutopilotPanel() {
  const qc = useQueryClient();
  const key = ["daily-content"];
  const q = useQuery({
    queryKey: key,
    queryFn: async () => listDailyContentFn({ headers: await getConsoleAuthHeaders() }),
    refetchInterval: 30000,
  });
  const refresh = () => qc.invalidateQueries({ queryKey: key });
  const prepare = useMutation({
    mutationFn: async () => prepareDailyContentFn({ headers: await getConsoleAuthHeaders() }),
    onSuccess: refresh,
  });
  const render = useMutation({
    mutationFn: async (data: { id: string; maxCents: number }) =>
      requestDailyRenderFn({ data, headers: await getConsoleAuthHeaders() }),
    onSuccess: refresh,
  });
  return (
    <section className="space-y-3 rounded-xl border border-border p-4">
      <h3 className="font-display text-xl">Content production</h3>
      <p className="text-xs text-muted-foreground">
        One daily concept, generated from active offers and recorded performance. Render requests go
        through NEXUS approval. No automatic public posting.
      </p>
      <p className="text-xs">
        Scheduled preparation: {q.data?.enabled ? "Enabled · worker required" : "Disabled"}
      </p>
      <button
        type="button"
        disabled={prepare.isPending}
        onClick={() => prepare.mutate()}
        className="rounded-full bg-primary px-4 py-2 text-xs text-primary-foreground"
      >
        Prepare today's concept
      </button>
      {(q.error || prepare.error || render.error) && (
        <p role="alert" className="text-xs text-destructive">
          {(q.error || prepare.error || render.error)?.message}
        </p>
      )}
      {q.data?.plans.map((item) => (
        <details key={item.id} className="rounded-lg border border-border p-3 text-sm">
          <summary className="cursor-pointer font-semibold">
            {item.plan_date} · {item.state} · {item.plan?.hook ?? "Concept pending"}
          </summary>
          {item.plan && (
            <div className="mt-3 space-y-2 whitespace-pre-wrap break-words text-xs">
              <p>
                <strong>Offer:</strong> {item.plan.offerCode}
              </p>
              <p>
                <strong>Concept:</strong> {item.plan.concept}
              </p>
              <p>
                <strong>Script:</strong> {item.plan.script}
              </p>
              <p>
                <strong>Visual direction:</strong> {item.plan.visualPrompt}
              </p>
              <p>
                <strong>Instagram:</strong> {item.plan.instagramCaption}
              </p>
              <p>
                <strong>YouTube:</strong> {item.plan.youtubeTitle} — {item.plan.youtubeDescription}
              </p>
              <p>
                <strong>TikTok manual export:</strong> {item.plan.tiktokCaption}
              </p>
              <p>
                <strong>Measure:</strong> {item.plan.measurement}
              </p>
              <button
                type="button"
                className="text-primary underline"
                onClick={() => {
                  const blob = new Blob([JSON.stringify(item.plan, null, 2)], {
                    type: "application/json",
                  });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = "trinity-content-" + item.plan_date + ".json";
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                }}
              >
                Download creative and captions
              </button>
              {item.state === "ready" && (
                <form
                  className="space-y-2 rounded-lg border border-border p-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const cost = Number(new FormData(e.currentTarget).get("cents"));
                    if (Number.isInteger(cost) && cost > 0)
                      render.mutate({ id: item.id, maxCents: cost });
                  }}
                >
                  <label className="block">
                    Verified provider estimate (US cents)
                    <input
                      name="cents"
                      type="number"
                      min={1}
                      max={10000}
                      required
                      className="mt-1 block w-full rounded-lg border border-border bg-background p-2"
                    />
                  </label>
                  <label className="flex gap-2">
                    <input type="checkbox" required />I reviewed the prompt and confirmed the
                    provider's expected price. This creates an approval request, not a render.
                  </label>
                  <button
                    type="submit"
                    disabled={render.isPending}
                    className="text-primary underline"
                  >
                    Request NEXUS render approval
                  </button>
                </form>
              )}
              {item.graph_id && (
                <>
                  <p>
                    Render request recorded.{" "}
                    <Link to="/console/trinity" className="text-primary underline">
                      Review NEXUS
                    </Link>
                  </p>
                  <ContentPublicationHandoff planId={item.id} />
                </>
              )}
            </div>
          )}
        </details>
      ))}
    </section>
  );
}
