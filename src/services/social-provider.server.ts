import { z } from "zod";
import { approvedMediaUrl, type SocialDraft } from "@/domain/social-post";

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,200}$/);
const instagramConfig = () => {
  const account = process.env["TRINITY_INSTAGRAM_ACCOUNT_ID"] ?? "";
  const token = process.env["TRINITY_INSTAGRAM_ACCESS_TOKEN"] ?? "";
  const version = process.env["TRINITY_INSTAGRAM_GRAPH_VERSION"] ?? "";
  if (!/^\d+$/.test(account) || !token || !/^v\d+\.\d+$/.test(version))
    throw new Error("Instagram connection required");
  return { account, token, base: "https://graph.instagram.com/" + version + "/" };
};

async function jsonRequest(url: string, token: string, body?: URLSearchParams) {
  const res = await fetch(url, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + token,
      ...(body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
    },
    ...(body ? { body: body.toString() } : {}),
    redirect: "error",
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error("Provider request not confirmed");
  const result: unknown = await res.json();
  return result;
}
async function instagramAccount() {
  const cfg = instagramConfig();
  const account = z
    .object({
      id: z.string().optional(),
      user_id: z.union([z.string(), z.number()]).optional(),
      username: z.string(),
    })
    .parse(await jsonRequest(cfg.base + "me?fields=user_id,username", cfg.token));
  if (String(account.user_id ?? account.id) !== cfg.account)
    throw new Error("Instagram account mismatch");
  return { ...cfg, name: account.username };
}

async function youtubeAccount() {
  const channel = process.env["TRINITY_YOUTUBE_CHANNEL_ID"] ?? "";
  const client = process.env["TRINITY_YOUTUBE_CLIENT_ID"] ?? "";
  const secret = process.env["TRINITY_YOUTUBE_CLIENT_SECRET"] ?? "";
  const refresh = process.env["TRINITY_YOUTUBE_REFRESH_TOKEN"] ?? "";
  if (!/^UC[a-zA-Z0-9_-]{22}$/.test(channel) || !client || !secret || !refresh)
    throw new Error("YouTube connection required");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: client,
      client_secret: secret,
      refresh_token: refresh,
      grant_type: "refresh_token",
    }).toString(),
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error("YouTube authorization requires attention");
  const token = z.object({ access_token: z.string().min(1) }).parse(await res.json()).access_token;
  const channels = z
    .object({
      items: z.array(z.object({ id: z.string(), snippet: z.object({ title: z.string() }) })),
    })
    .parse(
      await jsonRequest(
        "https://www.googleapis.com/youtube/v3/channels?part=id,snippet&mine=true",
        token,
      ),
    );
  if (channels.items.length !== 1 || channels.items[0]?.id !== channel)
    throw new Error("YouTube channel mismatch");
  return { channel, token, name: channels.items[0].snippet.title };
}

export async function probeSocialConnection(channel: SocialDraft["channel"]) {
  try {
    const account = channel === "instagram" ? await instagramAccount() : await youtubeAccount();
    return {
      ok: true,
      label: account.name,
      detail: "Account read access verified; publishing permission requires a separate test.",
    };
  } catch {
    return {
      ok: false,
      label: "",
      detail:
        "Connection or account identity not verified. Check server credentials and permissions.",
    };
  }
}

export async function createInstagramContainer(post: SocialDraft, accountId: string) {
  const cfg = await instagramAccount();
  if (cfg.account !== accountId) throw new Error("Approved account changed");
  const url = approvedMediaUrl(post.assetUrl, process.env["TRINITY_SOCIAL_MEDIA_ORIGIN"] ?? "");
  if (!url) throw new Error("Media origin not approved");
  const result = await jsonRequest(
    cfg.base + cfg.account + "/media",
    cfg.token,
    new URLSearchParams({
      media_type: "REELS",
      video_url: url,
      caption: post.caption,
    }),
  );
  return z.object({ id }).parse(result).id;
}

export async function advanceInstagramContainer(container: string, accountId: string) {
  const cfg = await instagramAccount();
  if (cfg.account !== accountId) throw new Error("Approved account changed");
  const containerId = id.parse(container);
  const status = z
    .object({ status_code: z.string() })
    .parse(
      await jsonRequest(cfg.base + containerId + "?fields=status_code", cfg.token),
    ).status_code;
  if (status === "IN_PROGRESS") return { state: "waiting" as const };
  if (status !== "FINISHED") return { state: "review" as const };
  const result = await jsonRequest(
    cfg.base + cfg.account + "/media_publish",
    cfg.token,
    new URLSearchParams({ creation_id: containerId }),
  );
  return { state: "posted" as const, providerId: z.object({ id }).parse(result).id };
}

const VIDEO_LIMIT = 20 * 1024 * 1024;
async function loadApprovedVideo(raw: string) {
  const url = approvedMediaUrl(raw, process.env["TRINITY_SOCIAL_MEDIA_ORIGIN"] ?? "");
  if (!url) throw new Error("Media origin not approved");
  const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(25000) });
  if (!res.ok || !res.body || !res.headers.get("content-type")?.startsWith("video/mp4"))
    throw new Error("Approved MP4 unavailable");
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.length;
      if (size > VIDEO_LIMIT) throw new Error("Video exceeds worker upload limit");
      chunks.push(part.value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  if (bytes.length < 12 || new TextDecoder().decode(bytes.slice(4, 8)) !== "ftyp")
    throw new Error("Invalid MP4 content");
  return bytes;
}

export async function uploadYoutubeVideo(post: SocialDraft, accountId: string) {
  const cfg = await youtubeAccount();
  if (cfg.channel !== accountId) throw new Error("Approved account changed");
  const video = await loadApprovedVideo(post.assetUrl);
  const init = await fetch(
    "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
    {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(20000),
      headers: {
        Authorization: "Bearer " + cfg.token,
        "Content-Type": "application/json",
        "X-Upload-Content-Type": "video/mp4",
        "X-Upload-Content-Length": String(video.byteLength),
      },
      body: JSON.stringify({
        snippet: { title: post.title, description: post.caption, categoryId: "22" },
        status: {
          privacyStatus: post.privacy,
          selfDeclaredMadeForKids: post.madeForKids,
          containsSyntheticMedia: post.syntheticMedia,
        },
      }),
    },
  );
  if (!init.ok) throw new Error("YouTube upload session not confirmed");
  const location = init.headers.get("location");
  if (!location) throw new Error("YouTube upload session missing");
  const upload = new URL(location);
  if (
    upload.protocol !== "https:" ||
    !["www.googleapis.com", "youtube.googleapis.com"].includes(upload.hostname) ||
    upload.username ||
    upload.password ||
    !upload.pathname.startsWith("/upload/youtube/v3/videos")
  )
    throw new Error("Unexpected upload session");
  const res = await fetch(upload, {
    method: "PUT",
    redirect: "error",
    signal: AbortSignal.timeout(60000),
    headers: {
      Authorization: "Bearer " + cfg.token,
      "Content-Type": "video/mp4",
      "Content-Length": String(video.byteLength),
    },
    body: video,
  });
  if (!res.ok) throw new Error("YouTube upload outcome uncertain");
  const result = z
    .object({
      id,
      snippet: z.object({ channelId: z.string() }),
      status: z.object({ privacyStatus: z.string() }),
    })
    .parse(await res.json());
  if (result.snippet.channelId !== cfg.channel || result.status.privacyStatus !== post.privacy)
    throw new Error("Uploaded video requires review");
  return result.id;
}

function count(value: string | undefined) {
  return value !== undefined && Number.isSafeInteger(Number(value)) ? Number(value) : null;
}

export async function readSocialMetrics(
  channel: SocialDraft["channel"],
  providerId: string,
  accountId: string,
) {
  const post = id.parse(providerId);
  if (channel === "instagram") {
    const cfg = await instagramAccount();
    if (cfg.account !== accountId) throw new Error("Approved account changed");
    const data = z
      .object({
        id,
        like_count: z.number().int().nonnegative().optional(),
        comments_count: z.number().int().nonnegative().optional(),
      })
      .parse(
        await jsonRequest(cfg.base + post + "?fields=id,like_count,comments_count", cfg.token),
      );
    if (data.id !== post) throw new Error("Instagram media mismatch");
    return { likes: data.like_count ?? null, comments: data.comments_count ?? null, views: null };
  }
  const cfg = await youtubeAccount();
  if (cfg.channel !== accountId) throw new Error("Approved account changed");
  const data = z
    .object({
      items: z.array(
        z.object({
          id,
          snippet: z.object({ channelId: z.string() }),
          statistics: z.object({
            viewCount: z.string().regex(/^\d+$/).optional(),
            likeCount: z.string().regex(/^\d+$/).optional(),
            commentCount: z.string().regex(/^\d+$/).optional(),
          }),
        }),
      ),
    })
    .parse(
      await jsonRequest(
        "https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics&id=" +
          encodeURIComponent(post),
        cfg.token,
      ),
    );
  const video = data.items[0];
  if (
    data.items.length !== 1 ||
    !video ||
    video.id !== post ||
    video.snippet.channelId !== cfg.channel
  )
    throw new Error("YouTube video mismatch");
  return {
    likes: count(video.statistics.likeCount),
    comments: count(video.statistics.commentCount),
    views: count(video.statistics.viewCount),
  };
}
