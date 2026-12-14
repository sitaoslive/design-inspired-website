import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  getInstagramInsightsFn,
  refreshInstagramInsightsFn,
} from "@/lib/instagram-insights.functions";

export function InstagramInsightsPanel() {
  const qc = useQueryClient();
  const key = ["hq-instagram-insights"];
  const query = useQuery({
    queryKey: key,
    queryFn: async () => getInstagramInsightsFn({ headers: await getConsoleAuthHeaders() }),
  });
  const refresh = useMutation({
    mutationFn: async () => refreshInstagramInsightsFn({ headers: await getConsoleAuthHeaders() }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  });
  const data = query.data;
  const snapshot = data?.snapshot;
  return (
    <section className="space-y-3 rounded-xl border border-border bg-background p-4">
      <h3 className="font-display text-xl">Instagram intelligence</h3>
      <p className="text-xs text-muted-foreground">
        Actual account data via Windsor.ai. Separate from publishing permissions.
      </p>
      {query.isPending && (
        <p role="status" className="text-xs">
          Checking connection…
        </p>
      )}
      {query.isError && (
        <p role="alert" className="text-xs text-destructive">
          {query.error.message}
        </p>
      )}
      {data && !data.configured && (
        <p className="text-sm">
          Connection setup required. Add the Windsor API key and Instagram account ID in server
          secrets.
        </p>
      )}
      {data?.accountChanged && (
        <p role="alert" className="text-xs text-destructive">
          Account changed. Administrator review required before refresh.
        </p>
      )}
      {data?.configured && !data.accountChanged && (
        <button
          type="button"
          disabled={refresh.isPending}
          onClick={() => refresh.mutate()}
          className="rounded-full border border-primary px-4 py-2 text-xs text-primary disabled:opacity-50"
        >
          {refresh.isPending ? "Checking account…" : "Refresh Instagram data"}
        </button>
      )}
      {refresh.isError && (
        <p role="alert" className="text-xs text-destructive">
          {refresh.error.message}
        </p>
      )}
      {refresh.data?.reason === "recent_or_running" && (
        <p role="status" className="text-xs">
          A recent refresh exists or is still running. Refresh is limited to once per hour.
        </p>
      )}
      {snapshot?.profile && (
        <div className="rounded-lg border border-border p-3 text-sm">
          <p className="font-semibold">@{snapshot.profile.username}</p>
          <p>
            {snapshot.profile.followers_count ?? "Unavailable"} followers ·{" "}
            {snapshot.profile.media_count ?? "Unavailable"} posts
          </p>
          <p className="text-xs text-muted-foreground">Profile retrieved: {snapshot.profile_at}</p>
        </div>
      )}
      {snapshot?.profile_error && (
        <p className="text-xs text-destructive">
          Latest profile refresh failed. Any saved profile is historical.
        </p>
      )}
      {snapshot?.insights_error && (
        <p role="alert" className="text-xs text-destructive">
          {snapshot.insights_error === "insights_permission_required"
            ? "The linked Facebook Page needs Insights task permission. Reauthorize Windsor.ai with the correct Page access."
            : "Daily engagement unavailable. Verify the account and insights permissions."}{" "}
          Any saved metrics below are historical.
        </p>
      )}
      {snapshot?.daily && (
        <details className="rounded-lg border border-border p-3 text-xs">
          <summary className="cursor-pointer font-semibold">
            Daily performance · retrieved {snapshot.daily_at}
          </summary>
          <p className="mt-2 text-muted-foreground">
            Views, likes and comments by day. Missing values are not zero.
          </p>
          {snapshot.daily.length === 0 && <p>No daily records returned.</p>}
          {snapshot.daily.map((day) => (
            <p key={day.date} className="mt-2">
              {day.date}: {day.views ?? "—"} views · {day.likes ?? "—"} likes ·{" "}
              {day.comments ?? "—"} comments
            </p>
          ))}
        </details>
      )}
    </section>
  );
}
