import { devLinksExposed } from "../../../../server/auth-config.ts";
import { lastDevLink } from "../../../../server/email.ts";

export const dynamic = "force-dynamic";

// For tests only. It answers 404 unless NODE_ENV is not "production" and
// EXPOSE_DEV_LINKS=1, so a production build never serves a link.
export function GET(request: Request) {
  if (!devLinksExposed()) return new Response("Not found", { status: 404 });
  const email = new URL(request.url).searchParams.get("email") ?? "";
  const link = lastDevLink(email);
  if (!link) return new Response("Not found", { status: 404 });
  return Response.json({ link });
}
