import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";

import { authHeaders, authUrl, ensureAuthenticated, promptForToken, setToken,
         submitToken, withAuthRetry, __testing } from "../tts_hub/static/js/auth.js";
import { withDownload, withParam } from "../tts_hub/static/js/urls.js";

beforeEach(() => __testing.reset());

test("a hub without a token is untouched by every helper", () => {
  assert.deepEqual(authHeaders(), {});
  assert.equal(authUrl("/api/events"), "/api/events");
  assert.equal(authUrl("/api/history/x/audio?download=true"),
    "/api/history/x/audio?download=true");
});

test("a stored token travels as a header and as a query fallback", () => {
  setToken("  s3cret  ");
  assert.deepEqual(authHeaders(), { Authorization: "Bearer s3cret" });
  assert.equal(authUrl("/api/events"), "/api/events?token=s3cret");
  // EventSource URLs that already carry a query keep it intact.
  assert.equal(authUrl("/api/history?limit=50"), "/api/history?limit=50&token=s3cret");
});

test("tokens needing escaping stay valid in a URL", () => {
  setToken("a b&c=d");
  assert.equal(authUrl("/api/events"), "/api/events?token=a%20b%26c%3Dd");
});

test("download links append cleanly to a tokenised audio URL", () => {
  setToken("s3cret");
  assert.equal(withDownload(authUrl("/api/jobs/j1/audio")),
    "/api/jobs/j1/audio?token=s3cret&download=true");
  assert.equal(withParam("/api/x", "q", "a b"), "/api/x?q=a%20b");
});

test("a 401 opens the prompt once and replays the request with the new token", async () => {
  const sent = [];
  const send = () => {
    sent.push(authHeaders().Authorization);
    return { status: sent.length === 1 ? 401 : 200 };
  };

  const inFlight = withAuthRetry(send);
  await Promise.resolve();
  submitToken("late-token");

  assert.equal((await inFlight).status, 200);
  assert.deepEqual(sent, [undefined, "Bearer late-token"]);
});

test("a wrong token re-opens the prompt instead of failing the request", async () => {
  const sent = [];
  const send = () => {
    sent.push(authHeaders().Authorization);
    return { status: sent.length < 3 ? 401 : 200 };
  };

  const inFlight = withAuthRetry(send);
  await Promise.resolve();
  submitToken("wrong");
  await Promise.resolve();
  await Promise.resolve();
  submitToken("right");

  assert.equal((await inFlight).status, 200);
  assert.deepEqual(sent, [undefined, "Bearer wrong", "Bearer right"]);
});

test("a non-401 response never opens the prompt", async () => {
  let prompted = false;
  const stop = (await import("../tts_hub/static/js/auth.js"))
    .onPromptChange(() => { prompted = true; });
  const response = await withAuthRetry(() => ({ status: 422 }));
  stop();
  assert.equal(response.status, 422);
  assert.equal(prompted, false);
});

test("every waiter resumes from a single token submission", async () => {
  const first = promptForToken();
  const second = promptForToken();
  submitToken("shared");
  assert.deepEqual(await Promise.all([first, second]), ["shared", "shared"]);
});

test("startup retries until the hub stops answering 401", async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    return { status: calls.length === 1 ? 401 : 200 };
  };

  const booted = ensureAuthenticated(fetchImpl);
  await Promise.resolve();
  submitToken("good");

  assert.equal(await booted, true);
  assert.deepEqual(calls, ["/api/config", "/api/config?token=good"]);
});

test("an unreachable hub resolves instead of hanging the boot", async () => {
  const failing = async () => { throw new Error("connection refused"); };
  assert.equal(await ensureAuthenticated(failing), false);
});
