// Access token handling for a hub started with [hub] auth_token set.
//
// Dependency-free on purpose: no h.js, no DOM — the WebUI subscribes to
// onPromptChange() and node runs this module directly in the tests.
// When no token is stored (the default hub), every helper here is a no-op.
import { withParam } from "./urls.js";

const KEY = "aviary-token";
const store = () => globalThis.localStorage;

let token = "";
try { token = store()?.getItem(KEY) || ""; } catch { token = ""; }

let waiting = [];          // resolvers of pending promptForToken() calls
let listeners = [];        // UI subscribers to the "prompt open" state
let promptOpen = false;

function setPrompt(open) {
  promptOpen = open;
  for (const fn of listeners) fn(open);
}

export const onPromptChange = (fn) => { listeners.push(fn); return () => {
  listeners = listeners.filter(l => l !== fn);
}; };

export const isPromptOpen = () => promptOpen;
export const hasToken = () => Boolean(token);

export const authHeaders = () =>
  token ? { Authorization: `Bearer ${token}` } : {};

// EventSource and <audio src> cannot carry a header, so those URLs take the
// token as a query parameter instead.
export const authUrl = (url) => token ? withParam(url, "token", token) : url;

export function setToken(value) {
  token = (value || "").trim();
  try {
    if (token) store()?.setItem(KEY, token);
    else store()?.removeItem(KEY);
  } catch { /* private mode: keep it in memory for this session */ }
}

/** Open the login prompt; resolves once the user submits a token. */
export function promptForToken() {
  const pending = new Promise(resolve => waiting.push(resolve));
  setPrompt(true);
  return pending;
}

export function submitToken(value) {
  setToken(value);
  setPrompt(false);
  const resolvers = waiting;
  waiting = [];
  for (const resolve of resolvers) resolve(token);
}

/**
 * Run a request, and on 401 ask for a token once and replay it.
 * `send` must build a fresh request each call so the new token is picked up.
 */
export async function withAuthRetry(send) {
  const response = await send();
  if (response.status !== 401) return response;
  await promptForToken();
  return send();
}

/** Block startup until the hub answers something other than 401. */
export async function ensureAuthenticated(fetchImpl = globalThis.fetch) {
  for (;;) {
    let response;
    try {
      response = await fetchImpl(authUrl("/api/config"), { headers: authHeaders() });
    } catch {
      return false;   // hub unreachable: let the normal offline handling show
    }
    if (response.status !== 401) return true;
    await promptForToken();
  }
}

export const __testing = {
  reset() {
    token = "";
    waiting = [];
    listeners = [];
    promptOpen = false;
  },
};
