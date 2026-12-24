import { toNextJsHandler } from "better-auth/next-js";
import { getAuth } from "../../../../server/auth.ts";

// Better Auth's sign-in, callback and sign-out endpoints.
async function handle(request: Request, method: "GET" | "POST") {
  const handlers = toNextJsHandler(await getAuth());
  return handlers[method](request);
}

export const GET = (request: Request) => handle(request, "GET");
export const POST = (request: Request) => handle(request, "POST");
