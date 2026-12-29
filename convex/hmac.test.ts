/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { beforeEach, describe, expect, test } from "vitest";
import { sign, SIGNATURE_HEADER, signedHeaders, TIMESTAMP_HEADER } from "./lib/hmac";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const SECRET = "test-n8n-to-convex-secret";

beforeEach(() => {
  // `env` from _generated/server reads process.env in tests.
  process.env.N8N_TO_CONVEX_SECRET = SECRET;
});

async function ping(headers: Record<string, string>, path = "/n8n/ping") {
  const t = convexTest(schema, modules);
  return (await t.fetch(path, { method: "GET", headers })).status;
}

describe("signed requests from n8n", () => {
  test("a fresh request signed with the right secret is accepted", async () => {
    expect(await ping(await signedHeaders(SECRET, "/n8n/ping", Date.now()))).toBe(200);
  });

  test("a bad signature is rejected", async () => {
    const headers = await signedHeaders(SECRET, "/n8n/ping", Date.now());
    const flipped = headers[SIGNATURE_HEADER].replace(/^./, (c) => (c === "0" ? "1" : "0"));
    expect(await ping({ ...headers, [SIGNATURE_HEADER]: flipped })).toBe(401);
    expect(await ping({ ...headers, [SIGNATURE_HEADER]: "not-hex" })).toBe(401);
  });

  test("a signature made with another secret is rejected", async () => {
    expect(await ping(await signedHeaders("wrong-secret", "/n8n/ping", Date.now()))).toBe(401);
  });

  test("a signature for a different path is rejected", async () => {
    expect(await ping(await signedHeaders(SECRET, "/n8n/other", Date.now()))).toBe(401);
  });

  test("missing headers are rejected", async () => {
    expect(await ping({})).toBe(401);
    const headers = await signedHeaders(SECRET, "/n8n/ping", Date.now());
    expect(await ping({ [TIMESTAMP_HEADER]: headers[TIMESTAMP_HEADER] })).toBe(401);
  });

  test("a correctly signed request older than 5 minutes is rejected", async () => {
    const old = String(Math.floor(Date.now() / 1000) - 6 * 60);
    const headers = {
      [TIMESTAMP_HEADER]: old,
      [SIGNATURE_HEADER]: await sign(SECRET, old, "/n8n/ping"),
    };
    expect(await ping(headers)).toBe(401);
  });
});
