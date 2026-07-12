// Thin fetch wrapper: JSON in/out, plain-text errors surfaced as exceptions.
async function check(res) {
  if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
  const ct = res.headers.get("content-type") || "";
  return ct.includes("json") ? res.json() : res.text();
}

export const api = {
  get: (url) => fetch(url).then(check),
  post: (url, body, options = {}) => fetch(url, {
    method: "POST",
    headers: body !== undefined ? { "content-type": "application/json" } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
    ...options,
  }).then(check),
  del: (url) => fetch(url, { method: "DELETE" }).then(check),
  put: (url, body) => fetch(url, {
    method: "PUT", headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }).then(check),
  upload: (url, formData) => fetch(url, { method: "POST", body: formData }).then(check),
};
