import { redirect } from "next/navigation";
import { authProviders } from "../../server/auth-config.ts";
import { getUser } from "../../server/session.ts";
import { SignInForm } from "./sign-in-form.tsx";

export const dynamic = "force-dynamic";

export default async function SignInPage() {
  if (await getUser()) redirect("/");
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
        <SignInForm google={google} emailLink={emailLink} />
      ) : (
        <p role="alert" className="font-medium text-red-700">
          Sign-in is not set up on this server.
        </p>
      )}
    </main>
  );
}
