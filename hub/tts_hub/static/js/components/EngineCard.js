import { html, useState, useEffect, useRef } from "../h.js";
import { api } from "../api.js";
import { fmtMB, toast, STATUS_LABEL } from "../store.js";

const LED_CLASS = {
  ready: "ready", error: "error",
  installing: "busy", starting: "busy", stopping: "busy", stopped: "",
};

function LogDrawer({ engineId }) {
  const [lines, setLines] = useState([]);
  const boxRef = useRef(null);

  useEffect(() => {
    // Per-engine log SSE: connected only while the drawer is open.
    const es = new EventSource(`/api/engines/${engineId}/logs/stream`);
    es.addEventListener("log_snapshot", (ev) =>
      setLines(JSON.parse(ev.data).lines));
    es.addEventListener("log", (ev) =>
      setLines(prev => [...prev.slice(-399), JSON.parse(ev.data).line]));
    return () => es.close();
  }, [engineId]);

  useEffect(() => {
    if (boxRef.current) boxRef.current.scrollTop = boxRef.current.scrollHeight;
  }, [lines]);

  return html`<div class="logs" ref=${boxRef}>
    ${lines.length ? lines.join("\n") : "暂无日志"}
  </div>`;
}

export function EngineCard({ e }) {
  const [showLogs, setShowLogs] = useState(false);
  const act = (verb) => () =>
    api.post(`/api/engines/${e.id}/${verb}`).catch(err => toast(err.message, true));
  const busy = ["installing", "starting", "stopping"].includes(e.status);

  return html`<article class="card">
    <div class="ecard-head">
      <span class="led ${LED_CLASS[e.status] || ""}" title=${e.status}></span>
      <h3>${e.title}</h3>
      <span class="badge">${e.backend}</span>
    </div>
    <div class="ecard-meta">
      <span>:<b>${e.port}</b></span>
      <span>py <b>${e.python}</b></span>
      <span>内存 <b>${fmtMB(e.rss)}</b></span>
      <span>RTF <b>${e.last_rtf ?? "—"}</b></span>
      ${e.uptime != null && html`<span>运行 <b>${Math.floor(e.uptime / 60)}m</b></span>`}
    </div>
    <div class="ecard-status">
      ${e.status === "error"
        ? html`<span class="err">${STATUS_LABEL.error}:${e.error || ""}</span>`
        : STATUS_LABEL[e.status] || e.status}
    </div>
    <div class="ecard-actions">
      ${e.status === "stopped" || e.status === "error"
        ? html`<button class="btn primary" onClick=${act("start")}>启动</button>`
        : html`<button class="btn" disabled=${busy} onClick=${act("stop")}>停止</button>`}
      ${e.status === "ready" && html`
        <button class="btn ghost" onClick=${act("restart")}>重启</button>
        <a class="btn ghost" href="#studio?engine=${e.id}">生成 →</a>`}
      <span style="flex:1"></span>
      <button class="btn sm ghost" aria-expanded=${showLogs}
              onClick=${() => setShowLogs(!showLogs)}>
        日志 ${showLogs ? "▴" : "▾"}
      </button>
    </div>
    ${showLogs && html`<${LogDrawer} engineId=${e.id} />`}
  </article>`;
}
