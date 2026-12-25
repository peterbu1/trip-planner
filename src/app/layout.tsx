import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { signOutAction } from "../server/actions.ts";
import { getUser } from "../server/session.ts";
import "./globals.css";
import { buttonClass, secondaryClass } from "./ui.ts";

export const metadata: Metadata = {
  title: "Trip Planner",
  description: "Group trips that everyone can live with",
};

export default async function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  const user = await getUser();
  return (
    <html lang="en">
      <body className="bg-white font-sans text-slate-900 antialiased">
        <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 sm:py-10">
          {user ? (
            <header className="mb-6 flex flex-wrap items-center justify-between gap-2 text-sm">
              <Link href="/settings" className="underline">
                {user.email}
              </Link>
              <form action={signOutAction}>
                <button
                  type="submit"
                  className={`${buttonClass} ${secondaryClass}`}
                >
                  Sign out
                </button>
              </form>
            </header>
          ) : null}
          {children}
          <footer className="mt-12 border-t border-slate-200 pt-4 text-sm text-slate-600">
            <Link href="/privacy" className="underline">
              Privacy
            </Link>
          </footer>
        </div>
      </body>
    </html>
  );
}
