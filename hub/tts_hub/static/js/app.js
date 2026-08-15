import { html, render } from "./h.js";
import { t } from "./i18n.js";
import { route, toasts, engines, connectSSE, refreshVoices, fmtGB, go,
         activeJobList } from "./store.js";
import * as player from "./player.js";
import { IcEngines, IcStudio, IcVoices, IcHistory, IcSettings } from "./icons.js";
import { Engines } from "./pages/engines.js";
import { Studio } from "./pages/studio.js";
import { Voices } from "./pages/voices.js";
import { History } from "./pages/history.js";
import { Settings } from "./pages/settings.js";
import { DialogRoot } from "./components/Dialogs.js";
import { AuthGate } from "./components/AuthGate.js";
import { ensureAuthenticated } from "./auth.js";

const PAGES = {
  engines: { title: "nav.engines", ico: IcEngines, comp: Engines },
  studio: { title: "nav.studio", ico: IcStudio, comp: Studio },
  voices: { title: "nav.voices", ico: IcVoices, comp: Voices },
  history: { title: "nav.history", ico: IcHistory, comp: History },
  settings: { title: "nav.settings", ico: IcSettings, comp: Settings },
};
// old bookmarks
const ALIAS = { dashboard: "engines" };

function runningCount() {
  return engines.value.filter(e => e.status === "ready" && e.enabled !== false).length;
}

function App() {
  const cur = PAGES[ALIAS[route.value] || route.value] ? (ALIAS[route.value] || route.value) : "engines";
  const Page = PAGES[cur].comp;
  const running = runningCount();
  const totalRss = engines.value.reduce((s, e) => s + (e.rss || 0), 0);
  const active = activeJobList();
  const nav = (id, cls) => {
    const p = PAGES[id];
    return html`<button class="${cls} ${cur === id ? "active" : ""}" key=${id}
                        onClick=${() => { player.stop(); go(id); }}>
      <${p.ico} size=${cls === "tab-btn" ? 20 : 17} />
      <span class=${cls === "nav-btn" ? "grow" : ""}>${t(p.title)}</span>
      ${cls === "nav-btn" && id === "engines" && html`
        <span style="font-size:11px; font-weight:400; color:var(--color-accent-2-700); display:flex; align-items:center; gap:5px">
          <span class="dot dot-run" style="width:7px; height:7px"></span><span>${running}</span>
        </span>`}
    </button>`;
  };

  return html`<div class="shell">
    <aside class="side">
      <div class="brand">
        <img class="brand-mark" src="/assets/aviary-logo.svg" alt="Aviary" />
        <div>
          <div class="brand-name">Aviary</div>
          <div class="brand-sub">${t("app.brandSub")}</div>
        </div>
      </div>
      ${Object.keys(PAGES).map(id => nav(id, "nav-btn"))}
      <div style="flex:1"></div>
      <div class="side-foot">
        <div class="head"><span class="dot dot-run"></span><span>${t("app.running", { n: running })}</span></div>
        <div>${t("app.inMemory", { v: fmtGB(totalRss) })}</div>
        <div>${active.length
          ? t(active.length > 1 ? "app.jobsRunning" : "app.jobRunning", { n: active.length })
          : t("app.noJobs")}</div>
      </div>
    </aside>

    <div class="main">
      <div class="mob-top">
        <img class="brand-mark" src="/assets/aviary-logo.svg" alt="Aviary" />
        <div class="title">${t(PAGES[cur].title)}</div>
        <div style="flex:1"></div>
        <span style="font-size:11.5px; color:var(--color-neutral-600); display:flex; align-items:center; gap:5px">
          <span class="dot dot-run" style="width:7px; height:7px"></span><span>${t("app.running", { n: running })}</span>
        </span>
      </div>
      <div class="content"><div class="content-inner"><${Page} /></div></div>
      <nav class="tabbar">${Object.keys(PAGES).map(id => nav(id, "tab-btn"))}</nav>
    </div>

    ${active.length > 0 && cur !== "studio" && html`
      <button class="job-pill" onClick=${() => go("studio")}>
        <span class="dot pulse" style="background:currentColor"></span>
        ${active.length > 1 ? t("app.jobsPill", { n: active.length }) : t("app.generating")}
      </button>`}

    <${DialogRoot} />
    <${AuthGate} />

    <div class="toast-zone">
      ${toasts.value.map(t => html`<div class="toast" key=${t.id}>${t.msg}</div>`)}
    </div>
  </div>`;
}

render(html`<${App} />`, document.getElementById("app"));

// A guarded hub answers 401 until the browser has the token; the gate renders
// over the shell, and the live connections only start once it is satisfied.
ensureAuthenticated().then(() => {
  connectSSE();
  refreshVoices();
});
