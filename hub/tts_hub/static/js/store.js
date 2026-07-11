// Global state (signals) + the single /api/events SSE client.
import { signal } from "./h.js";
import { api } from "./api.js";

export const engines = signal([]);          // snapshots incl. capabilities
export const jobs = signal({});             // job_id -> snapshot
export const voices = signal([]);
export const route = signal(location.hash.slice(1).split("?")[0] || "engines");
export const theme = signal(localStorage.getItem("aviary-theme") || "system");
export const sseState = signal("connecting");
export const toasts = signal([]);
export const dialog = signal(null);         // {type:'confirm'|'upload'|'help'|'saveVoice', ...}

// Cross-page hand-offs.
export const studioPreset = signal(null);   // {engine, text, params, voice_id}
export const openConfigFor = signal(null);  // engine id whose config panel to open

window.addEventListener("hashchange", () => {
  route.value = location.hash.slice(1).split("?")[0] || "engines";
});

export function go(page) {
  location.hash = "#" + page;
}

export function setTheme(mode) {
  theme.value = mode;
  if (mode === "system") {
    delete document.documentElement.dataset.theme;
    localStorage.removeItem("aviary-theme");
  } else {
    document.documentElement.dataset.theme = mode;
    localStorage.setItem("aviary-theme", mode);
  }
}

let toastSeq = 0;
export function toast(msg) {
  const id = ++toastSeq;
  toasts.value = [...toasts.value, { id, msg }];
  setTimeout(() => { toasts.value = toasts.value.filter(t => t.id !== id); }, 3400);
}

export function confirmDialog(title, body, cta, fn) {
  dialog.value = { type: "confirm", title, body, cta, fn };
}

export function upsertEngine(snap) {
  const list = engines.value.slice();
  const i = list.findIndex(e => e.id === snap.id);
  if (i >= 0) list[i] = { ...list[i], ...snap };
  else list.push(snap);
  engines.value = list;
}

export async function refreshVoices() {
  try { voices.value = await api.get("/api/voices"); } catch { /* offline */ }
}

export function connectSSE() {
  const es = new EventSource("/api/events");
  es.addEventListener("snapshot", (ev) => {
    const d = JSON.parse(ev.data);
    engines.value = d.engines;
    const j = {};
    for (const job of d.jobs) j[job.id] = job;
    jobs.value = { ...jobs.value, ...j };
    sseState.value = "open";
  });
  es.addEventListener("engine", (ev) => upsertEngine(JSON.parse(ev.data)));
  es.addEventListener("engine_removed", (ev) => {
    const { id } = JSON.parse(ev.data);
    engines.value = engines.value.filter(e => e.id !== id);
  });
  es.addEventListener("job", (ev) => {
    const j = JSON.parse(ev.data);
    jobs.value = { ...jobs.value, [j.id]: j };
  });
  es.addEventListener("voices_changed", refreshVoices);
  es.onerror = () => { sseState.value = "reconnecting"; };
  return es;
}

// ---- formatting helpers ----
export const fmtGB = (bytes) =>
  !bytes ? "—" : (bytes / (1024 * 1024 * 1024)).toFixed(1) + " GB";

export const fmtUp = (sec) => {
  if (sec == null || sec <= 0) return "—";
  const min = Math.floor(sec / 60);
  if (min < 1) return "<1 m";
  if (min < 60) return min + " m";
  return Math.floor(min / 60) + " h " + (min % 60) + " m";
};

export const fmtDur = (s) => {
  if (s == null) return "—";
  return Math.floor(s / 60) + ":" + String(Math.round(s % 60)).padStart(2, "0");
};

// label is an i18n key — render with t(st.label).
export const STATUS = {
  stopped: { label: "status.stopped", dot: "var(--color-neutral-400)", pulse: false },
  installing: { label: "status.installing", dot: "var(--color-accent-500)", pulse: true },
  starting: { label: "status.starting", dot: "var(--color-accent-500)", pulse: true },
  ready: { label: "status.ready", dot: "var(--color-accent-2-500)", pulse: false },
  stopping: { label: "status.stopping", dot: "var(--color-accent-500)", pulse: true },
  error: { label: "status.error", dot: "var(--color-accent-800)", pulse: false },
};

export const activeJobList = () =>
  Object.values(jobs.value).filter(j =>
    ["queued", "starting_engine", "running"].includes(j.status));
