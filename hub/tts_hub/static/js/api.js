// Thin fetch wrapper: JSON in/out, plain-text errors surfaced as exceptions.
// Every call carries the access token when one is configured, and a 401 opens
// the login prompt once and then replays the request.
import { authHeaders, withAuthRetry } from "./auth.js";

async function check(res) {
  if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
  const ct = res.headers.get("content-type") || "";
  return ct.includes("json") ? res.json() : res.text();
}

const send = (init) => withAuthRetry(() => fetch(init.url, {
  ...init.options,
  headers: { ...(init.options?.headers || {}), ...authHeaders() },
})).then(check);

export const api = {
  get: (url) => send({ url }),
  post: (url, body, options = {}) => send({ url, options: {
    method: "POST",
    headers: body !== undefined ? { "content-type": "application/json" } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
    ...options,
  } }),
  del: (url) => send({ url, options: { method: "DELETE" } }),
  put: (url, body) => send({ url, options: {
    method: "PUT", headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  } }),
  upload: (url, formData) => send({ url, options: { method: "POST", body: formData } }),
};
