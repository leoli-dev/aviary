import { html, useState, useEffect, useRef } from "../h.js";
import { api } from "../api.js";
import { engines, jobs, toast, confirmDialog, dialog, fmtGB, fmtUp, STATUS,
         openConfigFor, activeJobList, go } from "../store.js";
import { IcRescan, IcHelp, IcLogs, IcSliders, IcWarn, IcStart, IcStop } from "../icons.js";

function LogDrawer({ engineId }) {
  const [lines, setLines] = useState([]);
  const boxRef = useRef(null);
  useEffect(() => {
    const es = new EventSource(`/api/engines/${engineId}/logs/stream`);
    es.addEventListener("log_snapshot", ev => setLines(JSON.parse(ev.data).lines));
    es.addEventListener("log", ev =>
      setLines(prev => [...prev.slice(-399), JSON.parse(ev.data).line]));
    return () => es.close();
  }, [engineId]);
  useEffect(() => {
    if (boxRef.current) boxRef.current.scrollTop = boxRef.current.scrollHeight;
  }, [lines]);
  return html`<div>
    <div class="logbox" ref=${boxRef}>
      ${lines.length
        ? lines.map(l => {
            const sp = l.indexOf(" ");
            return html`<div><span class="t">${l.slice(0, sp)}</span>  ${l.slice(sp + 1)}</div>`;
          })
        : "no output yet"}
    </div>
    <div class="log-hint">Live tail — streaming while this panel is open</div>
  </div>`;
}

function ConfigPanel({ e, onClose }) {
  const [port, setPort] = useState("");
  const [idle, setIdle] = useState(String(e.idle_unload_min));
  const [auto, setAuto] = useState(e.autostart);
  const [env, setEnv] = useState("");
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    api.get("/api/config").then(cfg => {
      const o = (cfg.engines || {})[e.id] || {};
      if (o.port != null) setPort(String(o.port));
      if (o.idle_unload_min != null) setIdle(String(o.idle_unload_min));
      if (o.autostart != null) setAuto(o.autostart);
      if (o.env) setEnv(Object.entries(o.env).map(([k, v]) => `${k}=${v}`).join("\n"));
      setLoaded(true);
    });
  }, [e.id]);

  const save = async () => {
    const cfg = await api.get("/api/config");
    const eng = { ...(cfg.engines || {}) };
    const over = {};
    if (port !== "" && Number(port) !== e.port) over.port = Number(port);
    if (Number(idle) !== e.idle_unload_min) over.idle_unload_min = Number(idle);
    if (auto !== e.autostart) over.autostart = auto;
    const envObj = {};
    for (const line of env.split("\n")) {
      const i = line.indexOf("=");
      if (i > 0) envObj[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
    if (Object.keys(envObj).length) over.env = envObj;
    if (eng[e.id]?.enabled === false) over.enabled = false;
    if (Object.keys(over).length) eng[e.id] = over; else delete eng[e.id];
    await api.put("/api/config", { engines: eng });
    await api.post("/api/engines/rescan");
    toast(`Saved to config.toml${e.status === "ready" ? " — restart to apply" : ""}`);
    onClose();
  };

  const disable = () => confirmDialog(
    `Disable ${e.title}?`,
    "It will disappear from Studio and cannot be started until re-enabled. No files are touched.",
    "Disable",
    async () => {
      const cfg = await api.get("/api/config");
      const eng = { ...(cfg.engines || {}) };
      eng[e.id] = { ...(eng[e.id] || {}), enabled: false };
      await api.put("/api/config", { engines: eng });
      await api.post("/api/engines/rescan");
      dialog.value = null;
      toast(`${e.title} disabled`);
    });

  return html`<div class="cfgbox">
    <div class="kicker">Engine configuration — overrides written to config.toml</div>
    <div class="cfg-grid">
      <div class="field"><label>Port</label>
        <input class="input" type="number" placeholder=${e.port} value=${port}
               disabled=${!loaded} onInput=${ev => setPort(ev.target.value)} />
      </div>
      <div class="field"><label>Unload when idle for</label>
        <select class="input" value=${idle} onChange=${ev => setIdle(ev.target.value)}>
          <option value="10">10 min</option>
          <option value="30">30 min</option>
          <option value="120">2 h</option>
          <option value="0">Never</option>
        </select>
      </div>
    </div>
    <label class="check">
      <input type="checkbox" checked=${auto} onChange=${ev => setAuto(ev.target.checked)} />
      Start automatically when the hub launches
    </label>
    <div class="field"><label>Environment overrides (one KEY=value per line — model variants live here)</label>
      <textarea class="input mono" style="min-height:64px; border-radius:18px;"
                placeholder="VOXCPM_MODEL=mlx-community/VoxCPM2-8bit"
                value=${env} onInput=${ev => setEnv(ev.target.value)}></textarea>
    </div>
    <div style="display:flex; gap:10px; align-items:center;">
      <button class="btn btn-primary" style="min-height:40px" onClick=${save}>Save configuration</button>
      <div style="flex:1"></div>
      <button class="btn btn-ghost" style="color:var(--color-accent-700); min-height:40px" onClick=${disable}>
        Disable engine
      </button>
    </div>
  </div>`;
}

function EngineCard({ e }) {
  const [logsOpen, setLogsOpen] = useState(false);
  const [cfgOpen, setCfgOpen] = useState(openConfigFor.value === e.id);
  useEffect(() => {
    if (openConfigFor.value === e.id) { setCfgOpen(true); openConfigFor.value = null; }
  }, []);

  const st = STATUS[e.status] || STATUS.stopped;
  const act = verb => () =>
    api.post(`/api/engines/${e.id}/${verb}`).catch(err => toast(err.message));
  const enable = async () => {
    const cfg = await api.get("/api/config");
    const eng = { ...(cfg.engines || {}) };
    if (eng[e.id]) { delete eng[e.id].enabled; if (!Object.keys(eng[e.id]).length) delete eng[e.id]; }
    await api.put("/api/config", { engines: eng });
    await api.post("/api/engines/rescan");
    toast(`${e.title} enabled`);
  };

  const statusLine = e.status === "ready" && e.idle_unload_min > 0
    ? `${st.label} · idle unload after ${e.idle_unload_min} min`
    : st.label;
  const busy = ["installing", "starting", "stopping"].includes(e.status);

  return html`<div class="card elev-sm ecard" style=${e.enabled ? "" : "opacity:.62"}>
    <div class="ecard-row">
      <span class="status-dot ${st.pulse ? "pulse" : ""}" title=${st.label}
            style="background:${e.enabled ? st.dot : "var(--color-neutral-300)"}"></span>
      <div style="min-width:150px">
        <div style="display:flex; align-items:center; gap:9px">
          <span class="ecard-name">${e.title}</span>
          <span class="tag tag-neutral">${e.backend}</span>
        </div>
        <div class="ecard-status">${statusLine}</div>
      </div>
      <div style="flex:1"></div>
      ${e.enabled ? html`
        <div class="ecard-stats">
          <div style="min-width:44px"><div class="lbl">Port</div><div class="val">${e.port}</div></div>
          <div style="min-width:52px"><div class="lbl">Memory</div><div class="val">${fmtGB(e.rss)}</div></div>
          <div style="min-width:44px"><div class="lbl">RTF</div><div class="val">${e.last_rtf ?? "—"}</div></div>
          <div style="min-width:52px"><div class="lbl">Uptime</div><div class="val">${fmtUp(e.uptime)}</div></div>
        </div>
        <div class="ecard-actions">
          ${(e.status === "stopped" || e.status === "error") && html`
            <button class="btn btn-primary" style="min-height:40px" onClick=${act("start")}>
              <${IcStart} /> Start
            </button>`}
          ${e.status === "ready" && html`
            <button class="btn btn-secondary" style="min-height:40px" onClick=${act("stop")}>
              <${IcStop} /> Stop
            </button>
            <button class="btn btn-secondary btn-icon" title="Restart" onClick=${act("restart")}>
              <${IcRescan} size=${15} />
            </button>`}
          ${busy && html`
            <button class="btn btn-secondary" style="min-height:40px" onClick=${act("stop")}>
              <${IcStop} /> Stop
            </button>`}
          <button class="btn btn-secondary" style="min-height:40px; ${logsOpen ? "background:color-mix(in srgb, var(--color-text) 10%, transparent)" : ""}"
                  aria-expanded=${logsOpen} onClick=${() => setLogsOpen(!logsOpen)}>
            <${IcLogs} size=${14} /> Logs
          </button>
          <button class="btn btn-secondary btn-icon" title="Configure engine"
                  style=${cfgOpen ? "background:color-mix(in srgb, var(--color-text) 10%, transparent)" : ""}
                  onClick=${() => setCfgOpen(!cfgOpen)}>
            <${IcSliders} size=${15} />
          </button>
        </div>` : html`
        <span class="tag tag-neutral">Disabled — hidden from Studio</span>
        <button class="btn btn-secondary" style="min-height:40px" onClick=${enable}>Enable</button>`}
    </div>

    ${e.enabled && e.status === "error" && e.error && html`
      <div class="notice notice-warn" style="margin-top:14px">
        <${IcWarn} size=${16} />
        <span style="flex:1">${e.error}</span>
        <button class="btn btn-ghost" style="color:var(--color-accent-800); font-size:12px"
                onClick=${() => setLogsOpen(true)}>Open logs</button>
      </div>`}

    ${e.status === "installing" && html`
      <div style="margin-top:14px">
        <div class="install-track"><div class="install-fill" style="width:100%"></div></div>
        <div style="font-size:12px; color:var(--color-neutral-600); margin-top:5px">
          Installing dependencies & downloading model weights — see logs for progress
        </div>
      </div>`}

    ${logsOpen && html`<${LogDrawer} engineId=${e.id} />`}
    ${cfgOpen && html`<${ConfigPanel} e=${e} onClose=${() => setCfgOpen(false)} />`}
  </div>`;
}

export function Engines() {
  const list = engines.value;
  const running = list.filter(e => e.status === "ready" && e.enabled !== false).length;
  const totalRss = list.reduce((s, e) => s + (e.rss || 0), 0);

  return html`<div>
    <div class="page-head">
      <div class="lead">
        <h2>Engines</h2>
        <p class="text-muted">Every voice engine on this Mac — start, stop, watch, configure.</p>
      </div>
      <button class="btn btn-secondary" style="min-height:40px"
              onClick=${() => { dialog.value = { type: "help" }; }}>
        <${IcHelp} size=${15} /> How to add an engine
      </button>
      <button class="btn btn-secondary" style="min-height:40px"
              onClick=${() => api.post("/api/engines/rescan").then(r => toast(`Rescanned — ${r.engines.length} engines`))}>
        <${IcRescan} size=${15} /> Rescan
      </button>
    </div>

    <div class="stat-grid">
      <div class="card stat-card">
        <div class="kicker">Running</div>
        <div class="num">${running}<small> / ${list.length}</small></div>
      </div>
      <div class="card stat-card">
        <div class="kicker">Memory in use</div>
        <div class="num">${fmtGB(totalRss)}</div>
      </div>
      <div class="card stat-card">
        <div class="kicker">Active jobs</div>
        <div class="num">${activeJobList().length}</div>
      </div>
    </div>

    ${list.length
      ? html`<div style="display:flex; flex-direction:column; gap:14px">
          ${list.map(e => html`<${EngineCard} e=${e} key=${e.id} />`)}
        </div>`
      : html`<div class="dashed-empty">
          No engines found. Drop a folder with an engine.toml under engines/ and hit Rescan.
        </div>`}

    <div class="foot-note">
      Engines live as folders with a manifest under <span class="mono">engines/</span>.
      Drop a new folder in and hit Rescan; delete a folder and rescan to remove one.
      Idle engines unload from memory automatically — that's a feature, not a crash.
    </div>
  </div>`;
}
