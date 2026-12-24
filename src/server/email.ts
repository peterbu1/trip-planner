import "server-only";
import { type Env, emailDelivery } from "./auth-config.ts";

const globalForLinks = globalThis as typeof globalThis & {
  tripPlannerDevLinks?: Map<string, string>;
};

function devLinks(): Map<string, string> {
  globalForLinks.tripPlannerDevLinks ??= new Map();
  return globalForLinks.tripPlannerDevLinks;
}

// The last link sent to an address, kept in memory in development only.
export function lastDevLink(email: string): string | undefined {
  return devLinks().get(email.toLowerCase());
}

type Fetch = typeof fetch;

// Sends a sign-in link. Production never prints or returns it.
export async function sendSignInLink(
  email: string,
  url: string,
  env: Env = process.env,
  send: Fetch = fetch,
): Promise<void> {
  const delivery = emailDelivery(env);
  if (delivery === "resend") {
    const response = await send("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: env.EMAIL_FROM,
        to: [email],
        subject: "Your Trip Planner sign-in link",
        text: `Sign in to Trip Planner:\n\n${url}\n\nThe link works once and expires soon. If you did not ask for it, ignore this email.`,
      }),
    });
    if (!response.ok) {
      throw new Error(`Sending the sign-in email failed (${response.status})`);
    }
    return;
  }
  if (delivery === "console") {
    devLinks().set(email.toLowerCase(), url);
    console.log(`[dev] Sign-in link for ${email}: ${url}`);
    return;
  }
  throw new Error("Emailed sign-in links are not set up");
}
