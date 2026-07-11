import { html, useState, useEffect } from "../h.js";
import { api } from "../api.js";
import { engines, toast, theme, setTheme } from "../store.js";

export function Settings() {
  const [cfg, setCfg] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get("/api/config").then(setCfg); }, []);

  const save = async () => {
    setBusy(true);
    try {
      const res = await api.put("/api/config", cfg);
      toast("已保存到 config.toml" + (res.note ? "(端口改动需重启 hub)" : ""));
    } catch (err) { toast(err.message, true); }
    finally { setBusy(false); }
  };

  const rescan = async () => {
    try {
      const res = await api.post("/api/engines/rescan");
      toast(`重新扫描完成:${res.engines.length} 个引擎`);
    } catch (err) { toast(err.message, true); }
  };

  const setEngineOver = (id, key, val) => {
    const eng = { ...(cfg.engines || {}) };
    eng[id] = { ...(eng[id] || {}) };
    if (val === "" || val == null) delete eng[id][key];
    else eng[id][key] = val;
    if (!Object.keys(eng[id]).length) delete eng[id];
    setCfg({ ...cfg, engines: eng });
  };

  if (!cfg) return html`<div class="page-head"><h2>设置</h2></div>`;
  return html`<div>
    <div class="page-head">
      <h2>设置</h2>
      <span style="flex:1"></span>
      <button class="btn" onClick=${rescan}>重新扫描引擎</button>
    </div>

    <div class="card panel" style="margin-bottom:14px">
      <h4>外观</h4>
      <div class="seg" role="group">
        ${["auto", "light", "dark"].map(m => html`
          <button class=${theme.value === m ? "on" : ""} onClick=${() => setTheme(m)}>
            ${{ auto: "跟随系统", light: "浅色", dark: "深色" }[m]}
          </button>`)}
      </div>
    </div>

    <div class="card panel" style="margin-bottom:14px">
      <h4>Hub</h4>
      <div class="field">
        <label>绑定地址 <span class="hint" style="display:inline">(0.0.0.0 = 局域网可访问;重启生效)</span></label>
        <input type="text" class="mono" value=${cfg.hub.host}
               onInput=${e => setCfg({ ...cfg, hub: { ...cfg.hub, host: e.target.value } })} />
      </div>
      <div class="field">
        <label>端口(重启生效)</label>
        <input type="number" class="mono" value=${cfg.hub.port}
               onInput=${e => setCfg({ ...cfg, hub: { ...cfg.hub, port: Number(e.target.value) } })} />
      </div>
      <div class="field">
        <label>上传大小上限(MB)</label>
        <input type="number" class="mono" value=${cfg.hub.max_upload_mb}
               onInput=${e => setCfg({ ...cfg, hub: { ...cfg.hub, max_upload_mb: Number(e.target.value) } })} />
      </div>
    </div>

    <div class="card panel" style="margin-bottom:14px">
      <h4>引擎覆盖(留空 = 用 engine.toml 默认)</h4>
      <div class="tbl-wrap"><table class="tbl">
        <thead><tr><th>引擎</th><th>端口</th><th>开机自启</th><th>空闲卸载(分钟,0=常驻)</th></tr></thead>
        <tbody>${engines.value.map(e => {
          const o = (cfg.engines || {})[e.id] || {};
          return html`<tr key=${e.id}>
            <td>${e.title} <span class="mono muted">:${e.port}</span></td>
            <td><input type="number" class="mono" style="width:90px" value=${o.port ?? ""}
                       placeholder=${e.port}
                       onInput=${ev => setEngineOver(e.id, "port", ev.target.value === "" ? null : Number(ev.target.value))} /></td>
            <td><input type="checkbox" checked=${o.autostart ?? e.autostart}
                       onChange=${ev => setEngineOver(e.id, "autostart", ev.target.checked)} /></td>
            <td><input type="number" class="mono" style="width:90px"
                       value=${o.idle_unload_min ?? ""} placeholder=${e.idle_unload_min}
                       onInput=${ev => setEngineOver(e.id, "idle_unload_min", ev.target.value === "" ? null : Number(ev.target.value))} /></td>
          </tr>`;
        })}</tbody>
      </table></div>
      <div class="hint" style="margin-top:8px">端口覆盖对运行中的引擎在下次启动时生效。</div>
    </div>

    <button class="btn primary" disabled=${busy} onClick=${save}>保存设置</button>
  </div>`;
}
