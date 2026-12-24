import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { signInPath, signInUrl } from "../next-path.ts";
import { getAuth } from "./auth.ts";

export interface SessionUser {
  id: string;
  name: string;
  email: string;
}

export { signInPath };

// The signed-in user, read from the session cookie on the server.
export async function getUser(): Promise<SessionUser | undefined> {
  const auth = await getAuth();
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return undefined;
  const { id, name, email } = session.user;
  return { id, name, email };
}

// Every page and server action with trip data calls this first. With no
// session it redirects to sign-in and nothing else runs. A page can pass its
// own path, so sign-in comes back to it.
export async function requireUser(returnTo?: string): Promise<SessionUser> {
  const user = await getUser();
  if (!user) redirect(signInUrl(returnTo));
  return user;
}
