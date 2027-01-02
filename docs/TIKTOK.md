# TikTok numbers

The Marketing page shows the shop's own TikTok account under the Instagram panel: followers, likes on all videos, public
videos and following, then the five newest public videos with their views, likes, comments and shares. Read only. Nothing
is posted, and no numbers are saved in the database.

**Every figure is a running total.** An account total is the count right now. A video's counts cover its whole life so
far. TikTok's Display API has no dates in these answers, so the page never says "last 28 days", and can't.

Code: `src/domain/tiktok.ts` (reading the answers), `src/server/tiktok.ts` (the requests),
`src/server/tiktok-connection.ts` (connecting, and keeping the sign-in working), `src/app/admin/marketing/tiktok-panel.tsx`
(the panel), `src/app/admin/marketing/tiktok/` (the owner's connection page). Everyone who can open Marketing sees the
numbers. Only the owner can open the connection page.

## What it asks TikTok for

| Request | Permission | Fields |
|---|---|---|
| `GET /v2/user/info/` | `user.info.basic` | `display_name` |
| `GET /v2/user/info/` | `user.info.stats` | `follower_count`, `likes_count`, `video_count`, `following_count` |
| `POST /v2/video/list/` | `video.list` | `id`, `title`, `video_description`, `create_time`, `share_url`, `view_count`, `like_count`, `comment_count`, `share_count` |
| `POST /v2/oauth/token/` | the app's key and secret | the first tokens from the owner's sign-in, then a new pair each time |
| `POST /v2/oauth/revoke/` | the app's key and secret | nothing. Ends the connection when the owner presses Disconnect |

TikTok moved these fields out of `user.info.basic`: the counts need `user.info.stats`, and `username`,
`profile_deep_link`, `bio_description` and `is_verified` need `user.info.profile`
([scope migration](https://developers.tiktok.com/bulletin/user-info-scope-migration)). The site asks for none of the
profile ones. One field without its permission makes TikTok refuse the whole request.

Don't ask for more. Posting, messages and ads permissions aren't used.

## What the panel can say

| State | Meaning |
|---|---|
| Isn't connected yet | A setting below is missing, or the owner hasn't connected the account. |
| TikTok needs to approve this | The sign-in works, but neither the totals nor the videos are allowed. If only one is, the other still shows. |
| Has expired or was turned off | TikTok refused the refresh token, or the app's secret was changed. The owner has to connect again. |
| Doesn't accept the app's details | The key or secret is wrong. |
| Is limiting requests | Each server process waits 10 minutes before asking again, unless the account is connected again. |
| Couldn't be loaded | TikTok is down or sent something unexpected, or the saved sign-in couldn't be read. The video board still works. |

"No figure" means TikTok sent nothing for that count. It isn't zero.

## Before connecting: two open questions

1. **Approval.** TikTok reviews an app before it can be used outside its sandbox, and its review rules say apps must not
   be for private or personal use. A page only the shop's staff can see may be refused. Ask TikTok before spending time
   on a submission.
2. **Sandbox.** An app's sandbox works without review for up to 10 TikTok accounts added as target users, so the shop's
   own account could be one. TikTok describes the sandbox as a place to test. Nothing was found that allows or forbids
   relying on it for everyday use.

## Connecting it (the owner)

1. On developers.tiktok.com, register an app and add **Login Kit** (for web) and the **Display API**.
2. Register the return address exactly as the connection page shows it. It is `SITE_URL` (or the project's production
   domain) followed by `/admin/marketing/tiktok/return`. TikTok wants it to start with `https` and to have nothing after it.
3. Choose only `user.info.basic`, `user.info.stats` and `video.list`.
4. Add a sandbox, and add the shop's TikTok account as a target user. Or submit the app for review.
5. In Vercel, under Project Settings > Environment Variables, add `TIKTOK_CLIENT_KEY` and `TIKTOK_CLIENT_SECRET` for
   **Production only**, as sensitive values. Use the sandbox's own key and secret while trying it there. Redeploy. Don't
   put the secret in a chat, an email or this repository.
6. Sign in to the site as the owner, at the same address as in step 2. Open Marketing, then **Connect TikTok**. Sign in
   with the shop's account and agree.
7. Check the account's name on the connection page. If the name can't be read, the page says so. If it's the wrong one, press **Connect again** after switching
   accounts on TikTok.

Nobody has to copy a token. Leave `TIKTOK_BASE_URL` unset. It is for tests, and is ignored unless it points at the same
machine.

If TikTok shows its own error page instead of its sign-in, the return address or the app's key doesn't match the app.

### How connecting is protected

- Opening the page, starting, finishing and disconnecting each check for the owner.
- Starting puts a random value in an HttpOnly cookie for 10 minutes. TikTok sends the same value back. If they don't
  match, nothing is sent to TikTok or saved, so a link can't connect someone else's account. Each sign-in has its own
  cookie, so two tabs don't undo each other. If both finish, the last one counts.
- The Connect button needs JavaScript. Without it the site's security policy blocks going on to TikTok.
- The one-time code goes from the server to TikTok with the app's secret. The browser is then sent to a clean address.
- A refused or failed sign-in leaves an earlier connection as it was.

## How the sign-in is kept

TikTok's page on managing tokens says an access token lasts 2 hours and a refresh token 180 days, and that each refresh
replaces the refresh token, after which the old one fails. (Other TikTok pages still say 24 hours and 365 days. The site
goes by the time TikTok sends with each token.) So the newest has to be saved.

- The newest tokens are in the `tiktok_connection` table, one row, encrypted (AES-256-GCM) with a key made from
  `TIKTOK_CLIENT_SECRET`. A copy of the database alone doesn't give access.
- The row is locked during a refresh, so two servers can't use the same refresh token at once. If a server
  stops halfway, the database ends its transaction after 10 seconds. If the database itself stops answering, each
  attempt gives up after 40 seconds, so the next one gets a turn.
- Changing `TIKTOK_CLIENT_SECRET` makes the saved tokens unreadable. Connect again afterwards.
- It refreshes only when someone opens Marketing or the connection page, or disconnects. If nobody does for as long as a refresh token lasts, or the answer to
  a refresh is lost on the way, the panel says it has expired and the owner has to connect again.
- To turn it off, press **Disconnect** on the connection page. It deletes the saved tokens, then asks TikTok to end that
  connection. If TikTok doesn't plainly confirm, the page says to remove the app in the TikTok account's settings too.
  If the database can't delete them, the page says TikTok wasn't disconnected. Disconnecting when nothing is left says
  so, and repeats that advice in case an earlier disconnect wasn't confirmed.

## Limits

- Not available here: views by day, profile views, reach, watch time, audience, traffic sources, private videos, or
  anything for a chosen period.
- TikTok's separate **API for Business** (Accounts API) has daily account figures. It is another app with its own access
  application, and isn't built here.
- Good numbers, and an answer that TikTok is limiting requests, are kept in each server process's memory for 10 minutes.
- Connecting a different account doesn't end the earlier one at TikTok. Press **Disconnect** first, or remove the app in
  that account's settings.
- Videos on the board aren't matched to their TikTok posts.

## Checked against TikTok's docs on 2027-01-02

Read through web search, because the docs site couldn't be opened from the build machine. Not tried with a real app or
account. Confirm these with the first real connection:

- Error names. `access_token_invalid`, `scope_not_authorized`, `scope_permission_missed`, `rate_limit_exceeded` and
  `invalid_grant` are in TikTok's docs. `invalid_client` and `unauthorized_client` are the usual OAuth names, not found there.
- Whether `user.info.stats` and `video.list` both work in a sandbox.
- The sign-in itself. TikTok's web guide gives the address, its parameters and the `state` check, and lists PKCE for apps
  and desktop but not for web, so none is sent.

Pages: [user info](https://developers.tiktok.com/docs/en/tiktok-api-v2-get-user-info),
[video list](https://developers.tiktok.com/docs/en/tiktok-api-v2-video-list),
[video fields](https://developers.tiktok.com/docs/en/tiktok-api-v2-video-object),
[permissions](https://developers.tiktok.com/docs/en/tiktok-api-scopes),
[tokens](https://developers.tiktok.com/docs/en/oauth-user-access-token-management),
[web sign-in](https://developers.tiktok.com/docs/en/login-kit-web),
[ending access](https://developers.tiktok.com/docs/en/oauth-revoke-a-user-access-token),
[errors](https://developers.tiktok.com/docs/en/tiktok-api-v2-error-handling),
[sandbox](https://developers.tiktok.com/blog/introducing-sandbox),
[review rules](https://developers.tiktok.com/docs/en/app-review-guidelines),
[API for Business access](https://business-api.tiktok.com/portal/docs/accounts-api-authentication/v1.3).
