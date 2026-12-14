# Trinity HQ publishing

The private HQ dashboard supports exact-caption, exact-video draft approval. The NEXUS scheduled endpoint handles one bounded social job per tick if TRINITY_SOCIAL_WORKER_ENABLED=true. Default disabled. Use immutable, versioned, public MP4 assets under /approved/ on TRINITY_SOCIAL_MEDIA_ORIGIN; no arbitrary URLs or credentials in URLs. YouTube uploads currently limited to 20 MiB. Instagram uses container creation and later status polling/publish; YouTube uses the official resumable upload initiation and a single bounded PUT. Interrupted or ambiguous submissions stop for reconciliation, not automatic replay.

Instagram Login configuration: TRINITY_INSTAGRAM_ACCOUNT_ID, TRINITY_INSTAGRAM_ACCESS_TOKEN, TRINITY_INSTAGRAM_GRAPH_VERSION, with approved business basic and content publishing scopes. Verify account read access and publication with the owner's professional account. If using Facebook Login, implement its distinct adapter rather than reusing this one.

YouTube: TRINITY_YOUTUBE_CHANNEL_ID, TRINITY_YOUTUBE_CLIENT_ID, TRINITY_YOUTUBE_CLIENT_SECRET, TRINITY_YOUTUBE_REFRESH_TOKEN; authorized upload and read scopes. Begin with a private test and set audience and altered/synthetic content disclosures correctly. Verify video processing and actual visibility before relying on distribution.

Metrics read currently exposes provider-returned like/comment counts and YouTube views; Instagram views/reach/insights, long-term metric history and conversion attribution require further work. No simulated statistics. Test endpoint is read-only, and does not establish publishing rights. Never enable the worker without checking credentials and the correct account.

Official API references: https://developers.facebook.com/docs/instagram/platform/instagram-api/changelog/ ; https://developers.facebook.com/docs/graph-api/reference/shadow-ig-user/media/ ; https://developers.facebook.com/docs/graph-api/reference/shadow-ig-user/media_publish/ ; https://developers.google.com/youtube/data/guides/using_resumable_upload_protocol ; https://developers.google.com/youtube/data/reference/rest/v3/videos.
