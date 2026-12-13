import assert from "node:assert/strict";
import test from "node:test";
import { renderServiceWorker } from "./render-sw.mjs";

test("service worker precaches the build hash and swallows cache quota errors", () => {
  const source = renderServiceWorker(
    ["/", "/assets/index-abc.js", "/models/wesendrift-v1.json", "/assets/literata.woff2"],
    "wesendrift-abc123",
  );
  assert.match(source, /wesendrift-abc123/);
  assert.match(source, /\/assets\/index-abc\.js/);
  assert.match(source, /cacheFirst/);
  assert.match(source, /networkFirst/);
  assert.match(source, /catch \{\s*return undefined;\s*\}/);
  assert.match(source, /cache\.put\(request, response\)/);
  assert.doesNotMatch(source, /https:\/\/grok\.com/);
});
