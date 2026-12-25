import "server-only";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { magicLink } from "better-auth/plugins";
import {
  assertProductionEnv,
  authProviders,
  googleEnabled,
} from "./auth-config.ts";
import { getDb } from "./db.ts";
import { sendSignInLink } from "./email.ts";
import * as schema from "./schema.ts";

async function createAuth() {
  const env = process.env;
  assertProductionEnv(env);
  const db = await getDb();
  const providers = authProviders(env);
  const dev = env.NODE_ENV !== "production";
  return betterAuth({
    database: drizzleAdapter(db, { provider: "pg", schema }),
    baseURL: env.BETTER_AUTH_URL || "http://localhost:3000",
    // Without a secret, Better Auth uses a fixed one in development and
    // refuses to start in production.
    secret: env.BETTER_AUTH_SECRET || undefined,
    trustedOrigins: dev
      ? ["http://localhost:3000", "http://127.0.0.1:3000"]
      : undefined,
    socialProviders: googleEnabled(env)
      ? {
          google: {
            clientId: env.GOOGLE_CLIENT_ID as string,
            clientSecret: env.GOOGLE_CLIENT_SECRET as string,
          },
        }
      : {},
    plugins: [
      ...(providers.emailLink
        ? [
            magicLink({
              sendMagicLink: ({ email, url }) => sendSignInLink(email, url),
            }),
          ]
        : []),
      // Last, so cookies set by server actions reach the browser.
      nextCookies(),
    ],
  });
}

type Auth = Awaited<ReturnType<typeof createAuth>>;

const globalForAuth = globalThis as typeof globalThis & {
  tripPlannerAuth?: Promise<Auth>;
};

// Built on first use, so a build without secrets still works.
export function getAuth(): Promise<Auth> {
  globalForAuth.tripPlannerAuth ??= createAuth().catch((error: unknown) => {
    globalForAuth.tripPlannerAuth = undefined;
    throw error;
  });
  return globalForAuth.tripPlannerAuth;
}
