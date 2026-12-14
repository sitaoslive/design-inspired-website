import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  checkSocialConnectionFn,
  createSocialDraftFn,
  decideSocialPostFn,
  listSocialPostsFn,
  refreshSocialMetricsFn,
} from "@/lib/trinity-social.functions";
import { socialDraftSchema, type SocialDraft } from "@/domain/social-post";

export function TrinitySocialPanel() {
  const qc = useQueryClient();
  const key = ["trinity-social-posts"];
  const [channel, setChannel] = useState<SocialDraft["channel"]>("instagram");
  const [error, setError] = useState("");
  const [confirmed, setConfirmed] = useState<string | null>(null);
  const query = useQuery({
    queryKey: key,
    queryFn: async () => listSocialPostsFn({ headers: await getConsoleAuthHeaders() }),
    refetchInterval: 30000,
  });
  const refresh = () => qc.invalidateQueries({ queryKey: key });
  const save = useMutation({
    mutationFn: async (data: SocialDraft) =>
      createSocialDraftFn({ data, headers: await getConsoleAuthHeaders() }),
    onSuccess: refresh,
  });
  const decide = useMutation({
    mutationFn: async (data: { id: string; action: "approve" | "cancel" }) =>
      decideSocialPostFn({ data, headers: await getConsoleAuthHeaders() }),
    onSuccess: refresh,
  });
  const check = useMutation({
    mutationFn: async (value: SocialDraft["channel"]) =>
      checkSocialConnectionFn({ data: { channel: value }, headers: await getConsoleAuthHeaders() }),
  });
  const metrics = useMutation({
    mutationFn: async (id: string) =>
      refreshSocialMetricsFn({ data: { id }, headers: await getConsoleAuthHeaders() }),
    onSuccess: refresh,
  });
  return (
    <section className="space-y-4 rounded-xl border border-primary/40 bg-background p-4">
      <h3 className="font-display text-xl">Content & distribution</h3>
      <p className="text-xs text-muted-foreground">
        Prepare an approved video, schedule its exact caption and review recorded platform metrics.
        Publishing is disabled until the worker and account permissions are configured.
      </p>
      <p className="text-xs">
        Worker setting:{" "}
        {query.data?.workerEnabled ? "Enabled · live verification required" : "Disabled"}
      </p>
      <div className="flex flex-wrap gap-2">
        {(["instagram", "youtube"] as const).map((value) => (
          <button
            type="button"
            key={value}
            disabled={check.isPending}
            onClick={() => check.mutate(value)}
            className="rounded-full border border-border px-3 py-2 text-xs"
          >
            Test {value}
          </button>
        ))}
      </div>
      {check.data && (
        <p role="status" className="text-xs">
          {check.data.channel}: {check.data.label} {check.data.detail}
        </p>
      )}
      <details className="rounded-lg border border-border p-3">
        <summary className="cursor-pointer font-semibold text-sm">Prepare a publication</summary>
        <form
          className="mt-3 grid gap-3 md:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const scheduled = f.get("scheduledFor");
            const scheduledFor =
              typeof scheduled === "string" && scheduled ? new Date(scheduled) : new Date();
            if (!Number.isFinite(scheduledFor.getTime())) {
              setError("Invalid schedule");
              return;
            }
            const parsed = socialDraftSchema.safeParse({
              channel,
              title: f.get("title"),
              caption: f.get("caption"),
              assetUrl: f.get("assetUrl"),
              campaign: f.get("campaign"),
              privacy: channel === "instagram" ? "public" : f.get("privacy"),
              madeForKids: f.has("madeForKids"),
              syntheticMedia: f.has("syntheticMedia"),
              scheduledFor: scheduledFor.toISOString(),
            });
            if (!parsed.success) {
              setError(
                "Check the caption, title, approved video URL, campaign label and schedule.",
              );
              return;
            }
            setError("");
            save.mutate(parsed.data);
          }}
        >
          <label className="text-xs">
            Channel
            <select
              value={channel}
              onChange={(e) => setChannel(e.target.value === "youtube" ? "youtube" : "instagram")}
              className="mt-1 block w-full rounded border border-border bg-card p-2"
            >
              <option value="instagram">Instagram Reels</option>
              <option value="youtube">YouTube</option>
            </select>
          </label>
          <label className="text-xs">
            Title
            <input
              name="title"
              required
              maxLength={100}
              className="mt-1 block w-full rounded border border-border bg-card p-2"
            />
          </label>
          <label className="text-xs md:col-span-2">
            Approved MP4 URL
            <input
              type="url"
              name="assetUrl"
              required
              className="mt-1 block w-full rounded border border-border bg-card p-2"
            />
          </label>
          <label className="text-xs md:col-span-2">
            Exact caption / description
            <textarea
              name="caption"
              required
              maxLength={2200}
              className="mt-1 block w-full rounded border border-border bg-card p-2"
            />
          </label>
          <label className="text-xs">
            Campaign tracking label
            <input
              name="campaign"
              required
              maxLength={100}
              placeholder="content-sprint-launch"
              className="mt-1 block w-full rounded border border-border bg-card p-2"
            />
          </label>
          <label className="text-xs">
            Schedule (your local time)
            <input
              type="datetime-local"
              name="scheduledFor"
              className="mt-1 block w-full rounded border border-border bg-card p-2"
            />
          </label>
          {channel === "youtube" && (
            <label className="text-xs">
              Visibility
              <select
                name="privacy"
                className="mt-1 block w-full rounded border border-border bg-card p-2"
              >
                <option value="private">Private test</option>
                <option value="unlisted">Unlisted</option>
                <option value="public">Public</option>
              </select>
            </label>
          )}
          <label className="flex gap-2 text-xs">
            <input type="checkbox" name="madeForKids" /> Made for kids
          </label>
          <label className="flex gap-2 text-xs">
            <input type="checkbox" name="syntheticMedia" /> Realistic altered or synthetic content
          </label>
          <p className="text-xs text-muted-foreground md:col-span-2">
            Confirm media rights, audience settings and any platform-required AI disclosure in the
            actual asset and caption before approving.
          </p>
          <button
            type="submit"
            disabled={save.isPending}
            className="rounded-full bg-primary px-4 py-2 text-xs font-bold text-primary-foreground"
          >
            Save draft only
          </button>
        </form>
      </details>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      {(query.error || save.error || decide.error || check.error || metrics.error) && (
        <p role="alert" className="text-xs text-destructive">
          {(query.error || save.error || decide.error || check.error || metrics.error)?.message}
        </p>
      )}
      {save.isSuccess && (
        <p role="status" className="text-xs text-primary">
          Draft saved. Nothing published.
        </p>
      )}
      {query.data?.posts.map((post) => (
        <article key={post.id} className="space-y-2 rounded-lg border border-border p-3 text-xs">
          <p className="font-semibold">
            {post.channel} · {post.title} ·{" "}
            {post.status === "posted" ? "Provider accepted; processing may continue" : post.status}
          </p>
          <p className="whitespace-pre-wrap break-words">{post.caption}</p>
          <a
            href={post.asset_url}
            target="_blank"
            rel="noreferrer"
            className="text-primary underline"
          >
            Review exact video
          </a>
          <p>Target account: {post.account_id}</p>
          <p>
            Visibility: {post.privacy} · Campaign: {post.campaign} ·{" "}
            {new Date(post.scheduled_for).toLocaleString()}
          </p>
          <p>
            Made for kids: {post.made_for_kids ? "Yes" : "No"} · Synthetic content:{" "}
            {post.synthetic_media ? "Yes" : "No"}
          </p>
          {post.status === "draft" && (
            <div className="space-y-2">
              <label className="flex gap-2">
                <input
                  type="checkbox"
                  checked={confirmed === post.id}
                  onChange={(e) => setConfirmed(e.target.checked ? post.id : null)}
                />{" "}
                I approve this exact account, video, caption, schedule, visibility and disclosure.
              </label>
              <button
                type="button"
                disabled={confirmed !== post.id || decide.isPending}
                onClick={() => decide.mutate({ id: post.id, action: "approve" })}
                className="rounded-full bg-primary px-3 py-2 text-primary-foreground disabled:opacity-40"
              >
                Approve scheduled publication
              </button>
            </div>
          )}
          {["draft", "approved", "waiting"].includes(post.status) && (
            <button
              type="button"
              disabled={decide.isPending}
              onClick={() => decide.mutate({ id: post.id, action: "cancel" })}
              className="text-destructive underline"
            >
              Cancel before submission
            </button>
          )}
          {post.status === "posted" && (
            <button
              type="button"
              disabled={metrics.isPending}
              onClick={() => metrics.mutate(post.id)}
              className="text-primary underline"
            >
              Refresh actual metrics
            </button>
          )}
          {post.metrics && (
            <p>
              Views: {post.metrics.views ?? "Unavailable"} · Likes:{" "}
              {post.metrics.likes ?? "Unavailable"} · Comments:{" "}
              {post.metrics.comments ?? "Unavailable"} · {post.metrics_at}
            </p>
          )}
          {post.status === "review" && (
            <p className="text-destructive">
              Check the provider before retrying. The external outcome may be uncertain.
            </p>
          )}
        </article>
      ))}
    </section>
  );
}
