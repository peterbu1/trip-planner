import "server-only";

export type Env = Record<string, string | undefined>;

export type EmailDelivery = "resend" | "console" | "none";

export interface AuthProviders {
  google: boolean;
  emailLink: boolean;
  emailDelivery: EmailDelivery;
}

// Google is used only when both its variables are set.
export function googleEnabled(env: Env): boolean {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
}

// Emailed links go out through Resend when it is configured. Without it, only
// development prints the link in the server console. Production without a key
// has no emailed sign-in.
export function emailDelivery(env: Env): EmailDelivery {
  if (env.RESEND_API_KEY && env.EMAIL_FROM) return "resend";
  if (env.NODE_ENV !== "production") return "console";
  return "none";
}

export function authProviders(env: Env = process.env): AuthProviders {
  const delivery = emailDelivery(env);
  return {
    google: googleEnabled(env),
    emailLink: delivery !== "none",
    emailDelivery: delivery,
  };
}

// Tests may read the last emailed link, but only outside production and only
// when asked. In a production build NODE_ENV is fixed, so this is always false.
export function devLinksExposed(env: Env = process.env): boolean {
  return env.NODE_ENV !== "production" && env.EXPOSE_DEV_LINKS === "1";
}

// Problems that make a production start unsafe. Development and tests are
// permissive. Each message names the variable, never its value.
export function productionProblems(env: Env): string[] {
  if (env.NODE_ENV !== "production") return [];
  const problems: string[] = [];
  if ((env.BETTER_AUTH_SECRET ?? "").length < 32) {
    problems.push("BETTER_AUTH_SECRET must be set to 32 or more characters");
  }
  if (!env.DATABASE_URL) {
    problems.push(
      "DATABASE_URL must be set (a host's disk is temporary, so PGlite would lose data)",
    );
  }
  if (!(env.BETTER_AUTH_URL ?? "").startsWith("https://")) {
    problems.push("BETTER_AUTH_URL must be the public https address");
  }
  return problems;
}

export function assertProductionEnv(env: Env = process.env): void {
  const problems = productionProblems(env);
  if (problems.length > 0) {
    throw new Error(`Unsafe production settings: ${problems.join("; ")}`);
  }
}
