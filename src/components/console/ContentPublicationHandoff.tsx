import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { z } from "zod";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import { prepareContentPublicationFn } from "@/lib/content-autopilot.functions";
import { socialChannelSchema } from "@/domain/social-post";

const inputSchema = z.object({
  id: z.string().uuid(),
  channel: socialChannelSchema,
  assetUrl: z.string().url().max(2000),
  privacy: z.enum(["private", "unlisted", "public"]),
  madeForKids: z.boolean(),
  syntheticMedia: z.boolean(),
  scheduledFor: z.string().datetime(),
});

export function ContentPublicationHandoff({ planId }: { planId: string }) {
  const qc = useQueryClient();
  const [error, setError] = useState("");
  const [channel, setChannel] = useState<"instagram" | "youtube">("instagram");
  const save = useMutation({
    mutationFn: async (data: z.infer<typeof inputSchema>) =>
      prepareContentPublicationFn({ data, headers: await getConsoleAuthHeaders() }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["trinity-social-posts"] }),
  });
  return (
    <details className="rounded-lg border border-border p-3">
      <summary className="cursor-pointer font-semibold">
        Prepare publication from reviewed render
      </summary>
      <p className="mt-2 text-muted-foreground">
        After the render is reconciled in NEXUS, upload the inspected video to the approved media
        origin. The original content plan supplies the title, caption and campaign label. This saves
        one draft per channel, never publishes.
      </p>
      <form
        className="mt-3 space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const raw = form.get("schedule");
          const time = typeof raw === "string" && raw ? new Date(raw) : new Date();
          if (!Number.isFinite(time.getTime())) {
            setError("Invalid schedule");
            return;
          }
          const parsed = inputSchema.safeParse({
            id: planId,
            channel,
            assetUrl: form.get("asset"),
            privacy: channel === "instagram" ? "public" : form.get("privacy"),
            madeForKids: form.has("kids"),
            syntheticMedia: form.has("synthetic"),
            scheduledFor: time.toISOString(),
          });
          if (!parsed.success) {
            setError("Check the media URL and schedule.");
            return;
          }
          setError("");
          save.mutate(parsed.data);
        }}
      >
        <label className="block">
          Destination
          <select
            value={channel}
            onChange={(e) => setChannel(e.target.value === "youtube" ? "youtube" : "instagram")}
            className="block w-full rounded border border-border bg-background p-2"
          >
            <option value="instagram">Instagram Reels</option>
            <option value="youtube">YouTube</option>
          </select>
        </label>
        <label className="block">
          Reviewed MP4 URL
          <input
            name="asset"
            type="url"
            required
            className="block w-full rounded border border-border bg-background p-2"
          />
        </label>
        <label className="block">
          Schedule (local time)
          <input
            name="schedule"
            type="datetime-local"
            className="block w-full rounded border border-border bg-background p-2"
          />
        </label>
        {channel === "youtube" && (
          <label className="block">
            Visibility
            <select
              name="privacy"
              className="block w-full rounded border border-border bg-background p-2"
            >
              <option value="private">Private test</option>
              <option value="unlisted">Unlisted</option>
              <option value="public">Public</option>
            </select>
          </label>
        )}
        <label className="flex gap-2">
          <input type="checkbox" name="kids" /> Made for kids
        </label>
        <label className="flex gap-2">
          <input type="checkbox" name="synthetic" defaultChecked /> Realistic altered or synthetic
          content
        </label>
        <label className="flex gap-2">
          <input type="checkbox" required /> I reviewed the exact render, rights and required
          disclosures.
        </label>
        <button
          type="submit"
          disabled={save.isPending}
          className="rounded-full bg-primary px-3 py-2 text-primary-foreground"
        >
          Save publication draft
        </button>
      </form>
      {(error || save.error) && (
        <p role="alert" className="mt-2 text-destructive">
          {error || save.error?.message}
        </p>
      )}
      {save.data && (
        <p role="status" className="mt-2 text-primary">
          {save.data.created
            ? "Draft saved in Content & distribution. Review and approve there."
            : "A publication already exists for this plan and channel: " + save.data.status}
        </p>
      )}
    </details>
  );
}
