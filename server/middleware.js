import { randomUUID } from "node:crypto";

export function securityHeaders(req, res, next) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Permissions-Policy", "geolocation=(), microphone=(), camera=()");
  next();
}

export function requestId(req, res, next) {
  const incoming = req.headers["x-request-id"];
  const id = typeof incoming === "string" && /^[a-zA-Z0-9_-]{8,64}$/.test(incoming)
    ? incoming
    : randomUUID();
  req.id = id;
  res.setHeader("X-Request-Id", id);
  next();
}
