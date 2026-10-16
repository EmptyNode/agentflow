import test from "node:test";
import assert from "node:assert/strict";
import { createRateLimiter } from "../server/middleware.js";

function mockRes() {
  const headers = {};
  let statusCode = 200;
  let body = null;
  return {
    headers,
    get statusCode() { return statusCode; },
    get body() { return body; },
    setHeader(k, v) { headers[k] = v; },
    status(code) { statusCode = code; return this; },
    json(payload) { body = payload; return this; },
  };
}

test("rate limiter blocks requests above max within window", () => {
  const limiter = createRateLimiter({ max: 2, windowMs: 60000 });
  const req = { ip: "127.0.0.1" };
  let nextCount = 0;

  limiter(req, mockRes(), () => nextCount++);
  limiter(req, mockRes(), () => nextCount++);
  assert.equal(nextCount, 2);

  const blocked = mockRes();
  limiter(req, blocked, () => nextCount++);
  assert.equal(blocked.statusCode, 429);
  assert.equal(blocked.body.code, "RATE_LIMITED");
  assert.ok(blocked.headers["Retry-After"]);
});
