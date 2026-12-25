import Link from "next/link";
import { redirect } from "next/navigation";
import { safeNextPath } from "../../next-path.ts";
import { authProviders } from "../../server/auth-config.ts";
import { getUser } from "../../server/session.ts";
import { SignInForm } from "./sign-in-form.tsx";

export const dynamic = "force-dynamic";

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  // Only a path on this site, so a crafted link cannot send anyone elsewhere.
  const next = safeNextPath((await searchParams).next) ?? "/";
  if (await getUser()) redirect(next);
  const { google, emailLink } = authProviders();
  return (
    <main className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Sign in</h1>
        <p className="mt-1 text-slate-600">
          Sign in to plan trips with your friends.
        </p>
      </div>
      {google || emailLink ? (
        <SignInForm google={google} emailLink={emailLink} next={next} />
      ) : (
        <p role="alert" className="font-medium text-red-700">
          Sign-in is not set up on this server.
        </p>
      )}
      <p className="text-sm text-slate-600">
        What we store, and how to delete it:{" "}
        <Link href="/privacy" className="underline">
          privacy notice
        </Link>
        .
      </p>
    </main>
  );
}
