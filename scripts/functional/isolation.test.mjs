import { describe, expect, it } from "vitest";

import { isolatedEnvironment, isolationProblems } from "./isolation.mjs";

describe("functional test isolation", () => {
  it("accepts a local test database", () => {
    expect(isolationProblems({ TEST_DATABASE_URL: "postgres://u@127.0.0.1:5432/sde_test" })).toEqual([]);
    expect(isolationProblems({ TEST_DATABASE_URL: "postgres://u:p@localhost:5432/app_functional_test" })).toEqual([]);
  });

  it("stops when the test database is missing, with no fallback to DATABASE_URL", () => {
    expect(isolationProblems({ DATABASE_URL: "postgres://u@127.0.0.1/sde_test" })).toHaveLength(1);
    expect(isolationProblems({})).toHaveLength(1);
  });

  it("stops for a database that is not on this machine", () => {
    expect(isolationProblems({ TEST_DATABASE_URL: "postgres://u:p@db.example.com:5432/sde_test" })).not.toEqual([]);
    expect(isolationProblems({ TEST_DATABASE_URL: "not a url" })).not.toEqual([]);
  });

  it("stops for a local database that is not named as a test database", () => {
    expect(isolationProblems({ TEST_DATABASE_URL: "postgres://u@localhost/railway" })).not.toEqual([]);
  });

  it("builds the site's environment from scratch", () => {
    const env = isolatedEnvironment(
      { PATH: "/bin", TEST_DATABASE_URL: "postgres://u@localhost/sde_test", OPENAI_API_KEY: "real", STRIPE_SECRET_KEY: "real", INSTAGRAM_ACCESS_TOKEN: "real", TIKTOK_CLIENT_SECRET: "real", TIKTOK_REFRESH_TOKEN: "real", DATABASE_URL: "postgres://prod" },
      "http://127.0.0.1:4010",
      "http://127.0.0.1:3100",
    );
    expect(env.DATABASE_URL).toBe("postgres://u@localhost/sde_test");
    expect(env.OPENAI_API_KEY).not.toBe("real");
    expect(env.OPENAI_BASE_URL).toBe("http://127.0.0.1:4010/v1");
    expect(env.RESEND_BASE_URL).toBe("http://127.0.0.1:4010");
    expect(env.STRIPE_SECRET_KEY).not.toBe("real");
    expect(env.STRIPE_BASE_URL).toBe("http://127.0.0.1:4010");
    expect(env.INSTAGRAM_ACCESS_TOKEN).not.toBe("real");
    expect(env.INSTAGRAM_BASE_URL).toBe("http://127.0.0.1:4010/instagram");
    expect(env.TIKTOK_CLIENT_SECRET).not.toBe("real");
    expect(env.TIKTOK_REFRESH_TOKEN).not.toBe("real");
    expect(env.TIKTOK_BASE_URL).toBe("http://127.0.0.1:4010/tiktok");
    expect(Object.values(env).join(" ")).not.toContain("postgres://prod");
  });
});
