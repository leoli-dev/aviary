import assert from "node:assert/strict";
import test from "node:test";

import { mergeEngineOverride } from "../tts_hub/static/js/engine-config.js";
import { fmtDur } from "../tts_hub/static/js/format.js";
import { deleteVoice } from "../tts_hub/static/js/voice-actions.js";

test("fmtDur never renders :60", () => {
  assert.equal(fmtDur(59.7), "0:59");
  assert.equal(fmtDur(119.6), "1:59");
  assert.equal(fmtDur(120), "2:00");
  assert.equal(fmtDur(-1), "—");
});

test("unchanged ConfigPanel save preserves explicit overrides", () => {
  const saved = { port: 5066, idle_unload_min: 120, autostart: true,
    env: { MELO_LANG: "ZH" }, enabled: false };
  const result = mergeEngineOverride(saved, saved, {
    port: "5066", idle: "120", auto: true, env: "MELO_LANG=ZH",
  }, { port: 5066, idle_unload_min: 120, autostart: true });
  assert.deepEqual(result, saved);
});

test("ConfigPanel only changes the field the user edits", () => {
  const saved = { port: 5066, idle_unload_min: 120, autostart: true,
    env: { MELO_LANG: "ZH" }, enabled: false };
  const result = mergeEngineOverride(saved, saved, {
    port: "5067", idle: "120", auto: true, env: "MELO_LANG=ZH",
  }, { port: 5066, idle_unload_min: 120, autostart: true });
  assert.deepEqual(result, { ...saved, port: 5067 });
});

test("failed voice delete emits only an error and leaves the dialog open", async () => {
  const toasts = [];
  let refreshed = false;
  let closed = false;
  const ok = await deleteVoice({
    api: { del: async () => { throw new Error("permission denied"); } },
    refreshVoices: async () => { refreshed = true; },
    closeDialog: () => { closed = true; },
    toast: item => toasts.push(item),
    voice: { id: "v1", name: "Reference" },
  });
  assert.equal(ok, false);
  assert.equal(refreshed, false);
  assert.equal(closed, false);
  assert.equal(toasts.length, 1);
  assert.equal(toasts[0].kind, "error");
});
