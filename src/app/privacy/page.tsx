import Link from "next/link";

// Read at request time, so the owner can set it in the host's settings.
export const dynamic = "force-dynamic";

export const metadata = { title: "Privacy - Trip Planner" };

// Keep this list in step with src/server/schema.ts.
export default function PrivacyPage() {
  const contact = process.env.CONTACT_EMAIL?.trim();
  return (
    <main className="space-y-6">
      <h1 className="text-3xl font-bold tracking-tight">Privacy</h1>
      <section className="space-y-2">
        <h2 className="text-xl font-semibold">Who can use this app</h2>
        <p>
          Anyone who can sign in can use the app and create groups. It is not
          limited to people on an invite list. You see a group only if you
          joined it.
        </p>
      </section>
      <section className="space-y-2">
        <h2 className="text-xl font-semibold">What is stored</h2>
        <ul className="list-disc space-y-1 pl-5">
          <li>Your email address and name from sign-in.</li>
          <li>
            If you sign in with Google: your Google account ID, profile picture
            link and the sign-in tokens Google sends.
          </li>
          <li>
            For each sign-in session: your IP address and browser details, and
            when it expires. Emailed sign-in links are kept until they are used
            or expire.
          </li>
          <li>
            Groups you belong to, their trips, destination options, stays, cost
            items and travel estimates.
          </li>
          <li>
            Your details for each trip: budget, date ranges, must-haves,
            nice-to-haves, interests, ruled-out places and starting city.
          </li>
          <li>Your votes and the messages you post to a group.</li>
          <li>
            Whether you confirmed you are 18 or older, for AI suggestions. Per
            group we keep a count of AI requests per day, with no content.
          </li>
          <li>
            Invite links, stored only as a hash, so a link cannot be read back.
          </li>
        </ul>
        <p>We store no passwords.</p>
      </section>
      <section className="space-y-2">
        <h2 className="text-xl font-semibold">Who sees what</h2>
        <p>
          Your budget and must-haves are never shown to the group. The group
          sees whether you have filled in your details, vote totals, messages,
          and the options, stays and costs members add. Your own vote is shown
          only to you.
        </p>
      </section>
      <section className="space-y-2">
        <h2 className="text-xl font-semibold">AI suggestions</h2>
        <p>
          When a member asks for AI destination suggestions, the server sends
          Google (the Gemini API) the trip dates you typed, the group's starting
          cities (listed once each, with no names) and general interests. It
          never sends names, emails, budgets, must-haves, ruled-out places or
          messages. The suggestions it returns are saved as estimates, not live
          prices, and any member can edit or remove them.
        </p>
        <p>
          We use Google's free tier. Google says content sent on the free tier
          is used to improve Google products and may be read by people. You must
          be 18 or older to use AI suggestions, and we ask you to confirm before
          your first request. Do not type anything private into interests or
          cities. Suggestions list a fare from each starting city, so in a small
          group others may be able to guess who starts where.
        </p>
      </section>
      <section className="space-y-2">
        <h2 className="text-xl font-semibold">Services that handle data</h2>
        <ul className="list-disc space-y-1 pl-5">
          <li>Vercel hosts the app.</li>
          <li>Neon stores the database.</li>
          <li>Google, if you sign in with Google.</li>
          <li>Resend, if you ask for an emailed sign-in link.</li>
          <li>Google (Gemini API), if a member asks for AI suggestions.</li>
        </ul>
      </section>
      <section className="space-y-2">
        <h2 className="text-xl font-semibold">Deleting your data</h2>
        <p>
          Open{" "}
          <Link href="/settings" className="underline">
            Settings
          </Link>{" "}
          and choose Delete account. This removes your account, details, votes
          and sessions. Groups you organize are deleted with it, for every
          member. Your messages in other groups show as from a former member.
          Data is kept until you delete your account; there is no other
          retention rule.
        </p>
      </section>
      <section className="space-y-2">
        <h2 className="text-xl font-semibold">Contact</h2>
        {contact ? (
          <p>
            For anything this page cannot do, write to{" "}
            <a href={`mailto:${contact}`} className="underline">
              {contact}
            </a>
            .
          </p>
        ) : (
          <p>
            For anything this page cannot do, contact the person who invited
            you.
          </p>
        )}
      </section>
    </main>
  );
}
