import { httpRouter } from "convex/server";
import { env, httpAction } from "./_generated/server";
import { verifyRequest } from "./lib/hmac";

const http = httpRouter();

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/** The path n8n signs for GET requests: pathname plus any query string. */
function signedPath(request: Request) {
  const url = new URL(request.url);
  return url.pathname + url.search;
}

/**
 * Signed connection check for n8n. Returns 200 only for a fresh request signed
 * with N8N_TO_CONVEX_SECRET over `timestamp.path`; anything else gets 401.
 */
http.route({
  path: "/n8n/ping",
  method: "GET",
  handler: httpAction(async (_ctx, request) => {
    const ok = await verifyRequest(request, env.N8N_TO_CONVEX_SECRET, signedPath(request), Date.now());
    if (!ok) return json(401, { error: "Invalid or expired signature" });
    return json(200, { ok: true });
  }),
});

export default http;
