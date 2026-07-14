import { html, useState, useEffect } from "../h.js";
import { api } from "../api.js";
import { t, locale, setLocale } from "../i18n.js";
import { engines, toast, theme, setTheme, dialog, openConfigFor, go, STATUS } from "../store.js";

const LANG_CHIPS = [
  { id: "auto", label: null },       // label resolved via t("settings.langAuto")
  { id: "en", label: "English" },
  { id: "fr", label: "Français" },
  { id: "zh", label: "中文" },
];

export function Settings() {
  const [cfg, setCfg] = useState(null);
  useEffect(() => { api.get("/api/config").then(setCfg); }, []);

  const saveGlobal = async () => {
    try {
      const result = await api.put("/api/config", { hub: cfg.hub });
      toast(t(result.restart_required_fields?.length
        ? "settings.savedGlobalRestart" : "settings.savedGlobal"));
    } catch (err) { toast(err.message); }
  };

  const rescan = () => api.post("/api/engines/rescan")
    .then(r => toast(t("engines.rescanned", { n: r.engines.length })))
    .catch(err => toast(err.message));

  const openEngineCfg = (id) => { openConfigFor.value = id; go("engines"); };

  return html`<div>
    <div class="page-head">
      <div class="lead">
        <h2>${t("settings.title")}</h2>
        <p class="text-muted">${t("settings.tagline")}</p>
      </div>
    </div>

    <div style="display:flex; flex-direction:column; gap:18px; max-width:640px">
      <div class="card elev-sm" style="padding:18px 20px; gap:12px">
        <div class="kicker">${t("settings.appearance")}</div>
        <div style="display:flex; gap:8px; flex-wrap:wrap">
          ${["system", "light", "dark"].map(m => html`
            <button class="chip ${theme.value === m ? "on" : ""}" key=${m}
                    onClick=${() => setTheme(m)}>
              ${t({ system: "settings.themeSystem", light: "settings.themeLight", dark: "settings.themeDark" }[m])}
            </button>`)}
        </div>
      </div>

      <div class="card elev-sm" style="padding:18px 20px; gap:12px">
        <div class="kicker">${t("settings.language")}</div>
        <div style="display:flex; gap:8px; flex-wrap:wrap">
          ${LANG_CHIPS.map(l => html`
            <button class="chip ${locale.value === l.id ? "on" : ""}" key=${l.id}
                    onClick=${() => setLocale(l.id)}>
              ${l.label || t("settings.langAuto")}
            </button>`)}
        </div>
        <div style="font-size:12px; color:var(--color-neutral-600)">
          ${t("settings.langNote")}
        </div>
      </div>

      ${cfg && html`
      <div class="card elev-sm" style="padding:18px 20px; gap:14px">
        <div class="kicker">${t("settings.server")}</div>
        <div class="cfg-grid">
          <div class="field"><label>${t("settings.bindAddress")}</label>
            <input class="input mono" value=${cfg.hub.host}
                   onInput=${ev => setCfg({ ...cfg, hub: { ...cfg.hub, host: ev.target.value } })} />
          </div>
          <div class="field"><label>${t("cfg.port")}</label>
            <input class="input mono" type="number" value=${cfg.hub.port}
                   onInput=${ev => setCfg({ ...cfg, hub: { ...cfg.hub, port: Number(ev.target.value) } })} />
          </div>
          <div class="field"><label>${t("settings.uploadLimit")}</label>
            <input class="input mono" type="number" value=${cfg.hub.max_upload_mb}
                   onInput=${ev => setCfg({ ...cfg, hub: { ...cfg.hub, max_upload_mb: Number(ev.target.value) } })} />
          </div>
          <div class="field"><label>${t("settings.historyRetention")}</label>
            <input class="input mono" type="number" min="0" value=${cfg.hub.retention_days}
                   onInput=${ev => setCfg({ ...cfg, hub: { ...cfg.hub, retention_days: Number(ev.target.value) } })} />
          </div>
        </div>
        <div style="font-size:12px; color:var(--color-neutral-600)">${t("settings.historyRetentionNote")}</div>
        <div><button class="btn btn-primary" style="min-height:40px" onClick=${saveGlobal}>${t("common.save")}</button></div>
      </div>`}

      <div class="card elev-sm" style="padding:18px 20px; gap:12px">
        <div class="kicker">${t("settings.perEngine")}</div>
        <div style="display:flex; flex-direction:column">
          ${engines.value.map(e => {
            const st = STATUS[e.status] || STATUS.stopped;
            return html`<div class="set-row" key=${e.id}>
              <span class="dot" style="background:${e.enabled === false ? "var(--color-neutral-300)" : st.dot}"></span>
              <span style="font-size:14px; font-weight:600; flex:1">${e.title}
                ${e.enabled === false && html` <span class="tag tag-neutral">${t("settings.disabledTag")}</span>`}</span>
              <span style="font-size:12px; color:var(--color-neutral-600); font-variant-numeric:tabular-nums">:${e.port}</span>
              <button class="btn btn-ghost" style="min-height:40px; font-size:12.5px"
                      onClick=${() => openEngineCfg(e.id)}>${t("settings.configure")}</button>
            </div>`;
          })}
        </div>
        <div style="font-size:12px; color:var(--color-neutral-600)">
          ${t("settings.perEngineNote")}
        </div>
      </div>

      <div class="card elev-sm" style="padding:18px 20px; gap:12px">
        <div class="kicker">${t("settings.discovery")}</div>
        <p style="margin:0; font-size:13.5px; line-height:1.6">
          ${t("settings.discoveryText")}
        </p>
        <div style="display:flex; gap:10px">
          <button class="btn btn-secondary" style="min-height:40px" onClick=${rescan}>${t("settings.rescanEngines")}</button>
          <button class="btn btn-ghost" style="min-height:40px"
                  onClick=${() => { dialog.value = { type: "help" }; }}>${t("engines.howToAdd")}</button>
        </div>
      </div>
    </div>
  </div>`;
}
