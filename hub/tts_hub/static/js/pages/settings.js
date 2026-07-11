import { html, useState, useEffect } from "../h.js";
import { api } from "../api.js";
import { engines, toast, theme, setTheme, dialog, openConfigFor, go, STATUS } from "../store.js";

export function Settings() {
  const [cfg, setCfg] = useState(null);
  useEffect(() => { api.get("/api/config").then(setCfg); }, []);

  const saveGlobal = async () => {
    try {
      await api.put("/api/config", { hub: cfg.hub });
      toast("Saved — bind address and port apply on the next hub restart");
    } catch (err) { toast(err.message); }
  };

  const rescan = () => api.post("/api/engines/rescan")
    .then(r => toast(`Rescanned — ${r.engines.length} engines`))
    .catch(err => toast(err.message));

  const openEngineCfg = (id) => { openConfigFor.value = id; go("engines"); };

  return html`<div>
    <div class="page-head">
      <div class="lead">
        <h2>Settings</h2>
        <p class="text-muted">Changes are written straight to the hub's config file.</p>
      </div>
    </div>

    <div style="display:flex; flex-direction:column; gap:18px; max-width:640px">
      <div class="card elev-sm" style="padding:18px 20px; gap:12px">
        <div class="kicker">Appearance</div>
        <div style="display:flex; gap:8px; flex-wrap:wrap">
          ${["system", "light", "dark"].map(m => html`
            <button class="chip ${theme.value === m ? "on" : ""}" key=${m}
                    onClick=${() => setTheme(m)}>
              ${{ system: "Follow system", light: "Light", dark: "Dark" }[m]}
            </button>`)}
        </div>
      </div>

      ${cfg && html`
      <div class="card elev-sm" style="padding:18px 20px; gap:14px">
        <div class="kicker">Server</div>
        <div class="cfg-grid">
          <div class="field"><label>Bind address</label>
            <input class="input mono" value=${cfg.hub.host}
                   onInput=${ev => setCfg({ ...cfg, hub: { ...cfg.hub, host: ev.target.value } })} />
          </div>
          <div class="field"><label>Port</label>
            <input class="input mono" type="number" value=${cfg.hub.port}
                   onInput=${ev => setCfg({ ...cfg, hub: { ...cfg.hub, port: Number(ev.target.value) } })} />
          </div>
          <div class="field"><label>Upload limit (MB)</label>
            <input class="input mono" type="number" value=${cfg.hub.max_upload_mb}
                   onInput=${ev => setCfg({ ...cfg, hub: { ...cfg.hub, max_upload_mb: Number(ev.target.value) } })} />
          </div>
        </div>
        <div><button class="btn btn-primary" style="min-height:40px" onClick=${saveGlobal}>Save</button></div>
      </div>`}

      <div class="card elev-sm" style="padding:18px 20px; gap:12px">
        <div class="kicker">Per-engine configuration</div>
        <div style="display:flex; flex-direction:column">
          ${engines.value.map(e => {
            const st = STATUS[e.status] || STATUS.stopped;
            return html`<div class="set-row" key=${e.id}>
              <span class="dot" style="background:${e.enabled === false ? "var(--color-neutral-300)" : st.dot}"></span>
              <span style="font-size:14px; font-weight:600; flex:1">${e.title}
                ${e.enabled === false && html` <span class="tag tag-neutral">disabled</span>`}</span>
              <span style="font-size:12px; color:var(--color-neutral-600); font-variant-numeric:tabular-nums">:${e.port}</span>
              <button class="btn btn-ghost" style="min-height:40px; font-size:12.5px"
                      onClick=${() => openEngineCfg(e.id)}>Configure</button>
            </div>`;
          })}
        </div>
        <div style="font-size:12px; color:var(--color-neutral-600)">
          Port, autostart, idle unload and env overrides live on each engine's card.
        </div>
      </div>

      <div class="card elev-sm" style="padding:18px 20px; gap:12px">
        <div class="kicker">Engine discovery</div>
        <p style="margin:0; font-size:13.5px; line-height:1.6">
          Engines are folders with an <span class="mono">engine.toml</span> under
          <span class="mono">engines/</span>. Add a folder and rescan; delete a folder
          and rescan to remove it. Disabling an engine hides it without touching files.
        </p>
        <div style="display:flex; gap:10px">
          <button class="btn btn-secondary" style="min-height:40px" onClick=${rescan}>Rescan engines</button>
          <button class="btn btn-ghost" style="min-height:40px"
                  onClick=${() => { dialog.value = { type: "help" }; }}>How to add an engine</button>
        </div>
      </div>
    </div>
  </div>`;
}
