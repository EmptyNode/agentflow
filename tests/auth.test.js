import test from "node:test";
import assert from "node:assert/strict";
import {
  hashPassword,
  verifyPassword,
  signSessionToken,
  verifySessionToken,
  parseCookies,
  serializeSessionCookie,
} from "../server/auth.js";

test("hashPassword and verifyPassword use salted scrypt", async () => {
  const hash1 = await hashPassword("super-secret-123");
  const hash2 = await hashPassword("super-secret-123");
  assert.notEqual(hash1, hash2);
  assert.equal(await verifyPassword("super-secret-123", hash1), true);
  assert.equal(await verifyPassword("wrong-password", hash1), false);
  await assert.rejects(() => hashPassword("short"), /at least 8 characters/);
});

test("signSessionToken and verifySessionToken reject tampered or expired tokens", () => {
  const secret = "test-secret-key";
  const user = { id: "u-1", email: "a@example.com", name: "Alice" };
  const token = signSessionToken(user, secret, 3600);
  const verified = verifySessionToken(token, secret);
  assert.equal(verified.id, "u-1");
  assert.equal(verified.email, "a@example.com");

  assert.equal(verifySessionToken(token, "wrong-secret"), null);
  assert.equal(verifySessionToken(token + "x", secret), null);

  const expired = signSessionToken(user, secret, -10);
  assert.equal(verifySessionToken(expired, secret), null);
});

test("cookie serializer and parser handle HttpOnly Secure flags", () => {
  const header = serializeSessionCookie("abc.def", { secure: true, maxAgeSeconds: 120 });
  assert.match(header, /HttpOnly/);
  assert.match(header, /Secure/);
  assert.match(header, /SameSite=Lax/);
  const parsed = parseCookies("foo=bar; agentflow_session=abc.def");
  assert.equal(parsed.agentflow_session, "abc.def");
});
