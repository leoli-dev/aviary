import assert from "node:assert/strict";
import test from "node:test";

import { appendPage, mergeNewest, remaining }
  from "../tts_hub/static/js/history-data.js";

const row = (id, extra = {}) => ({ id, engine: "fake", ...extra });

test("the next page appends below what is already on screen", () => {
  const loaded = [row("c"), row("b")];
  assert.deepEqual(appendPage(loaded, [row("a")]).map(r => r.id), ["c", "b", "a"]);
});

test("a page overlapping the list cannot duplicate rows", () => {
  const loaded = [row("c"), row("b")];
  const merged = appendPage(loaded, [row("b"), row("a")]);
  assert.deepEqual(merged.map(r => r.id), ["c", "b", "a"]);
});

test("new generations land on top without dropping loaded pages", () => {
  const loaded = [row("c"), row("b"), row("a")];
  const merged = mergeNewest(loaded, [row("d"), row("c"), row("b")]);
  assert.deepEqual(merged.map(r => r.id), ["d", "c", "b", "a"]);
});

test("a refreshed row is replaced by its newer copy", () => {
  const loaded = [row("c", { rtf: null }), row("b")];
  const merged = mergeNewest(loaded, [row("c", { rtf: 0.4 })]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].rtf, 0.4);
});

test("the load-more count reflects rows still on the server", () => {
  assert.equal(remaining(130, 100), 30);
  assert.equal(remaining(100, 100), 0);
  // A row deleted elsewhere must not produce a negative button label.
  assert.equal(remaining(99, 100), 0);
});
