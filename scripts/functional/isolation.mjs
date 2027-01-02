// The rule for functional tests: a local test database and local stand-in services, or nothing.
// There is no fallback to real services. Unit-tested in isolation.test.mjs.

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

function hostOf(value) {
  try {
    return new URL(value).hostname;
  } catch {
    return null;
  }
}

/**
 * Returns the problems that make a functional test run unsafe. An empty list means safe.
 * @param {Record<string, string | undefined>} env
 */
export function isolationProblems(env) {
  const problems = [];
  const database = env.TEST_DATABASE_URL;
  if (!database) {
    problems.push("TEST_DATABASE_URL is not set. Functional tests need their own local Postgres database.");
  } else {
    const host = hostOf(database);
    if (host === null) problems.push("TEST_DATABASE_URL is not a valid address.");
    else if (!LOCAL_HOSTS.has(host)) problems.push(`TEST_DATABASE_URL points at "${host}". Only a database on this machine is allowed.`);
    const name = (() => {
      try {
        return new URL(database).pathname.slice(1);
      } catch {
        return "";
      }
    })();
    if (host !== null && !/test/i.test(name)) problems.push(`The test database name ("${name}") must contain "test".`);
  }
  return problems;
}

/**
 * The complete environment for the site under test. Built from scratch: nothing is inherited from the
 * caller except what is needed to find Node, so a real key or database address cannot leak in.
 */
export function isolatedEnvironment(env, standInOrigin, siteOrigin) {
  return {
    PATH: env.PATH ?? "",
    HOME: env.HOME ?? "",
    NODE_ENV: "production",
    DATABASE_URL: env.TEST_DATABASE_URL,
    OPENAI_API_KEY: "test-key-not-real",
    OPENAI_BASE_URL: `${standInOrigin}/v1`,
    RESEND_API_KEY: "test-key-not-real",
    RESEND_BASE_URL: standInOrigin,
    STRIPE_SECRET_KEY: "test-key-not-real",
    STRIPE_BASE_URL: standInOrigin,
    NOTIFY_EMAIL_TO: "owner@example.test",
    NOTIFY_EMAIL_FROM: "Functional test <test@example.test>",
    ADMIN_PASSWORD: "functional-test-password",
    SITE_URL: siteOrigin,
    // Invoicing: a made-up webhook signing secret, and a Gmail mailbox that is the local stand-in.
    INVOICING_ENABLED: "true",
    STRIPE_WEBHOOK_SECRET: "whsec_functional_test_not_real",
    CRON_SECRET: "functional-test-cron-secret",
    EMAIL_INTAKE_ENABLED: "true",
    GMAIL_CLIENT_ID: "test-client-not-real",
    GMAIL_CLIENT_SECRET: "test-secret-not-real",
    GMAIL_REFRESH_TOKEN: "test-token-not-real",
    GMAIL_BASE_URL: standInOrigin,
    GOOGLE_TOKEN_URL: `${standInOrigin}/token`,
    GMAIL_INTAKE_ADDRESS: "sales@example.test",
    // Texting: made-up Twilio details, pointed at the stand-in.
    TWILIO_ACCOUNT_SID: "ACfunctionaltest0000000000000000",
    TWILIO_AUTH_TOKEN: "functional-test-twilio-token",
    TWILIO_FROM_NUMBER: "+18005550100",
    TWILIO_BASE_URL: standInOrigin,
    OWNER_ALERT_PHONE: "+19095550199",
    // The assistant's API key: made up, for the tests only.
    JR_API_KEY: "functional-test-agent-key-not-real-0000",
    // S&S Activewear: a made-up account, pointed at the stand-in.
    SS_ACCOUNT_NUMBER: "000000",
    SS_API_KEY: "functional-test-ss-key-not-real",
    SS_BASE_URL: standInOrigin,
    SS_IMAGE_BASE_URL: standInOrigin,
    // Instagram: a made-up access token, pointed at the stand-in.
    INSTAGRAM_ACCESS_TOKEN: "functional-test-instagram-token-not-real",
    INSTAGRAM_BASE_URL: `${standInOrigin}/instagram`,
    // TikTok: a made-up app and first refresh token, pointed at the stand-in.
    TIKTOK_CLIENT_KEY: "functional-test-tiktok-key-not-real",
    TIKTOK_CLIENT_SECRET: "functional-test-tiktok-secret-not-real",
    TIKTOK_REFRESH_TOKEN: "functional-test-tiktok-refresh-0",
    TIKTOK_BASE_URL: `${standInOrigin}/tiktok`,
  };
}
