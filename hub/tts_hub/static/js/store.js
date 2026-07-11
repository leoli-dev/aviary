// Global state (signals) + the single /api/events SSE client.
import { signal } from "./h.js";
import { api } from "./api.js";

export const engines = signal([]);          // snapshots incl. capabilities
export const jobs = signal({});             // job_id -> snapshot
export const voices = signal([]);
export const route = signal(location.hash.slice(1).split("?")[0] || "dashboard");
export const theme = signal(localStorage.getItem("tts-hub-theme") || "auto");
export const sseState = signal("connecting");
export const toasts = signal([]);

// Studio hand-off (History "载入 Studio" / Dashboard shortcuts).
export const studioPreset = signal(null);   // {engine, text, params, voice_id}

window.addEventListener("hashchange", () => {
  route.value = location.hash.slice(1).split("?")[0] || "dashboard";
});

export function setTheme(mode) {
  theme.value = mode;
  if (mode === "auto") {
    delete document.documentElement.dataset.theme;
    localStorage.removeItem("tts-hub-theme");
  } else {
    document.documentElement.dataset.theme = mode;
    localStorage.setItem("tts-hub-theme", mode);
  }
}

let toastSeq = 0;
export function toast(msg, isErr = false) {
  const id = ++toastSeq;
  toasts.value = [...toasts.value, { id, msg, isErr }];
  setTimeout(() => { toasts.value = toasts.value.filter(t => t.id !== id); },
             isErr ? 6000 : 3200);
}

export function upsertEngine(snap) {
  const list = engines.value.slice();
  const i = list.findIndex(e => e.id === snap.id);
  // Partial snapshots (no capabilities key) keep previously known caps.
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
  // Native EventSource auto-reconnects; snapshot on reconnect self-heals state.
  return es;
}

export const fmtMB = (bytes) =>
  !bytes ? "—" : bytes > 1024 * 1024 * 1024
    ? (bytes / (1024 * 1024 * 1024)).toFixed(1) + " GB"
    : Math.round(bytes / (1024 * 1024)) + " MB";

export const fmtDur = (s) => {
  if (s == null) return "—";
  if (s < 60) return s.toFixed(1) + "s";
  return Math.floor(s / 60) + "m" + String(Math.round(s % 60)).padStart(2, "0") + "s";
};

export const STATUS_LABEL = {
  stopped: "已停止", installing: "安装依赖中…", starting: "启动/加载模型中…",
  ready: "就绪", stopping: "停止中…", error: "错误",
};
