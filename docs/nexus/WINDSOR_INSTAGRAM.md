# Independent Windsor Instagram insights

The ChatGPT connection is not an application API key. Configure WINDSOR_API_KEY, TRINITY_WINDSOR_INSTAGRAM_ACCOUNT_ID and TRINITY_PLATFORM_OWNER_USER_ID in server secrets only. Apply migration 0062 in the verified project. Set TRINITY_INSTAGRAM_INSIGHTS_ENABLED=true only after testing the owner-only refresh in staging. The scheduled NEXUS endpoint runs a read at most every six hours; owner-triggered refresh is limited to one hour. Both profile and daily reads are independently validated; missing permissions preserve prior timestamped evidence, never fabricate zeros. Changed account ID stops the sync until reviewed.

Actual ChatGPT connection on 2026-12-14: trinityaibrand returned 15 followers and 9 posts; daily views/likes/comments read failed because the linked Facebook Page lacks Insights task permission. Reauthorize the correct Page with Insights permissions. No key was retrieved, no external publication performed, and the production database was not modified.

Windsor official reference: https://windsor.ai/documentation/reference/api/ . API key is a query parameter, never log or expose the complete request URL. No Windsor write actions enabled by this adapter. Direct Instagram publishing is still separate.
