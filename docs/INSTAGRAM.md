# Instagram numbers

The Marketing page shows totals for the shop's own Instagram account: followers now, and accounts reached, views,
accounts engaged, interactions and contact button taps for the last 28 days. Read only. Nothing is posted, and nothing
is saved in the database.

Code: `src/domain/instagram.ts` (reading the answers), `src/server/instagram.ts` (the requests),
`src/app/admin/marketing/instagram-panel.tsx` (the panel). The same people who can open Marketing can see it.

## Connecting it (the owner)

It uses the **Instagram API with Instagram Login**. No Facebook Page is needed.

1. In the Instagram app, make sure the account is a professional one (Business or Creator).
2. At developers.facebook.com, create an app and choose the use case **Manage messaging & content on Instagram**.
   If the page offers only the older choices, pick **Other**, then **Business**, then add the **Instagram** product.
3. Open **API setup with Instagram login**. Under permissions, have both of these on the app:
   - `instagram_business_basic`
   - `instagram_business_manage_insights`
4. Under **Generate access tokens**, choose **Add account**, sign in to the shop's Instagram account, and allow both
   permissions. Meta says the account has to be public.
5. Choose **Generate token** next to the account and copy it. Treat it like a password: don't put it in a chat, an
   email or this repository.
6. In Vercel, under Project Settings > Environment Variables, add `INSTAGRAM_ACCESS_TOKEN` for Production only, as a
   sensitive value. Redeploy. The panel should show the account's @name.

The app's other permissions (messages, comments, publishing) aren't used here. Leave them off the token where Meta
lets you.

Standard Access is enough for an account you own and have added to the app, so there is no App Review or business
verification. Those are for apps that read other people's accounts.

## The token lasts 60 days

When it runs out, the panel says so. Generate a new one (step 5), replace the value in Vercel and redeploy. The site
can't tell ahead of time when that will be, so set a reminder. Meta can also extend a token that is at least a day
old, but the site would then need somewhere safe to keep the new one. That isn't built.

## Limits

- Meta's figures can be up to 48 hours behind. Accounts reached and engaged are Meta's estimates.
- "No figure" means Meta sent nothing for that total. It isn't zero.
- Good numbers are kept in the server's memory for 10 minutes. After Meta limits requests, the site waits 10 minutes.
- It asks for API version v27.0 (`API_VERSION` in `src/server/instagram.ts`). Meta retires versions over time.
- Not included: trends by day, single posts, stories, follower demographics, follows and unfollows, or matching a
  video on the board to its post.

## Checked against Meta's docs on 2027-01-02

Read through web search, because the docs site couldn't be opened from the build machine. Not tried with a real
account. Confirm with the first real token:

- Meta's examples for reading an account put the token in the address. This code sends it in the `Authorization`
  header, which Meta shows for publishing on the same host.
- Meta gives no maximum for the range in what could be read. 28 days stays under the 30 often quoted for it.

Pages: [get started](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/get-started),
[account insights](https://developers.facebook.com/documentation/instagram-platform/api-reference/instagram-user/insights),
[overview](https://developers.facebook.com/documentation/instagram-platform/overview),
[refreshing a token](https://developers.facebook.com/docs/instagram-platform/reference/refresh_access_token/),
[errors](https://developers.facebook.com/docs/graph-api/guides/error-handling/).
