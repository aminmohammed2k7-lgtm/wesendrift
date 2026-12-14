import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const headers = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8")).headers[0].headers;

function value(key) {
  return headers.find((row) => row.key === key)?.value ?? "";
}

test("live headers stay strict and do not allow the grok script host", () => {
  const csp = value("Content-Security-Policy");
  assert.equal(csp.includes("https://grok.com"), false);
  assert.match(csp, /script-src 'self'/);
  assert.match(value("Strict-Transport-Security"), /max-age=63072000/);
  assert.equal(value("Cross-Origin-Opener-Policy"), "same-origin");
  assert.equal(value("Cross-Origin-Resource-Policy"), "same-origin");
  assert.equal(value("X-Frame-Options"), "DENY");
  assert.equal(value("X-Content-Type-Options"), "nosniff");
  assert.equal(value("Referrer-Policy"), "no-referrer");
  assert.equal(value("X-DNS-Prefetch-Control"), "off");
  assert.equal(value("X-Permitted-Cross-Domain-Policies"), "none");
  assert.match(value("Permissions-Policy"), /camera=\(\)/);
  assert.match(value("Permissions-Policy"), /microphone=\(\)/);
});
