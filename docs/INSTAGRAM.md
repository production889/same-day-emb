# Instagram numbers

The Marketing page shows totals for the shop's own Instagram account: followers now, and accounts reached, views,
accounts engaged, interactions and contact button taps, requested for the last 28 days. Read only. Nothing is posted,
and nothing is saved in the database.

Code: `src/domain/instagram.ts` (reading the answers), `src/server/instagram.ts` (the requests),
`src/app/admin/marketing/instagram-panel.tsx` (the panel). The same people who can open Marketing can see it.

## Connecting it (the owner)

It uses the **Instagram API with Unified Login**, which Meta recommends for new apps. The account has to be in a Meta
business portfolio. No Facebook Page is needed. Meta's menus change, so the names below may differ a little.

1. In the Instagram app, make sure the account is a professional one (Business or Creator) and public.
2. In Meta Business settings, make sure the account is in the shop's business portfolio.
3. In the app at developers.facebook.com, open the use case **Manage messaging & content on Instagram**, choose
   **Customize**, then **API setup with Unified login**.
4. Create a configuration of your own instead of using the default template:
   - Access token type: **System user access token**.
   - Assets: only the shop's Instagram account. No ad account.
   - Permissions: only `instagram_basic` and `instagram_manage_insights`.
   - Expiration: see below.

   Leave out every ads, publishing, comment and message permission. If `instagram_manage_insights` isn't in the list,
   add it under the use case's permissions first. If it still can't be chosen, stop there: the broad template has no
   insights permission, so its token wouldn't work here anyway.
5. Generate the token for the account with that configuration and copy it. Treat it like a password: don't put it in
   a chat, an email or this repository.
6. In Vercel, under Project Settings > Environment Variables, add `INSTAGRAM_ACCESS_TOKEN` for Production only, as a
   sensitive value. Redeploy. The panel should show the account's @name.
7. If the panel says it isn't clear which account to show, add the account's Instagram ID (a long number, not the
   @name) as `INSTAGRAM_ACCOUNT_ID` and redeploy. Some developers report that Meta only lists the account when the
   token also has `business_management`. That permission is broad. Setting the ID avoids it.

Standard Access is enough for an account you own, so there is no App Review. That is for apps that read other
people's accounts.

A token made with the older Instagram Login (`instagram_business_...` permissions) doesn't work here.

## When the token runs out

The configuration sets how long it lasts. One that never expires needs no upkeep, but works for anyone who gets hold
of it until it is turned off in Meta. One that expires has to be replaced in Vercel each time. The site can't renew it
or tell ahead of time, so set a reminder. Either way, the panel says so once the token stops working.

## Limits

- Meta's figures can be up to 48 hours behind. Accounts reached and engaged are Meta's estimates.
- The page says "28 days requested", not "last 28 days". As documented, Meta's answer
  gives a total without saying which days it covers, so the site can't tell if fewer were counted. Without dates in the request, Meta looks back only 24 hours.
- "No figure" means Meta sent nothing for that total. It isn't zero.
- Good numbers are kept in the server's memory for 10 minutes. After Meta limits requests, the site waits 10 minutes.
- It asks for API version v27.0 (`API_VERSION` in `src/server/instagram.ts`). Meta retires versions over time.
- Not included: trends by day, single posts, stories, follower demographics, follows and unfollows, or matching a
  video on the board to its post.

## Checked against Meta's docs on 2027-01-02

Read through web search, because the docs site couldn't be opened from the build machine. Not tried with a real
account.

Meta's pages give the host (`graph.facebook.com`), the token type, the two permissions, no Page, and reading an account
and its insights by ID. Confirm these with the first real token:

- `GET /me/assigned_instagram_accounts`, which finds the account, comes from other developers' guides. Meta's own
  page shows it for a business user, not for this kind of token.
- Meta's page for reading an account by ID also lists `pages_read_engagement`, for the older Facebook Login.
- The token goes in the `Authorization` header. Meta shows that for publishing, and the token in the address for reads.
- Meta's pages give no maximum range for account totals. Other developers report a limit of 30 days, with an error past
  it. This asks for 28. Compare the totals with the Instagram app once.
- The setup menu names above come from other developers' guides.

Pages: [overview](https://developers.facebook.com/documentation/instagram-platform/overview),
[account insights](https://developers.facebook.com/documentation/instagram-platform/api-reference/instagram-user/insights),
[the account](https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/),
[assigned accounts](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/business-user/assigned_instagram_accounts),
[login configurations](https://developers.facebook.com/documentation/facebook-login/facebook-login-for-business),
[errors](https://developers.facebook.com/docs/graph-api/guides/error-handling/).
