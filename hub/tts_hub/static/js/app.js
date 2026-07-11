import { html, render } from "./h.js";
import { route, toasts, sseState, connectSSE, refreshVoices } from "./store.js";
import { Dashboard } from "./pages/dashboard.js";
import { Studio } from "./pages/studio.js";
import { Voices } from "./pages/voices.js";
import { History } from "./pages/history.js";
import { Settings } from "./pages/settings.js";

const PAGES = {
  dashboard: { title: "引擎", ico: "▣", comp: Dashboard },
  studio:    { title: "生成", ico: "▶", comp: Studio },
  voices:    { title: "参考音", ico: "♪", comp: Voices },
  history:   { title: "历史", ico: "≡", comp: History },
  settings:  { title: "设置", ico: "⚙", comp: Settings },
};

function Nav({ cls }) {
  const cur = PAGES[route.value] ? route.value : "dashboard";
  return html`${Object.entries(PAGES).map(([id, p]) => html`
    <a class="${cls} ${cur === id ? "active" : ""}" href=${"#" + id} key=${id}>
      <span class="nav-ico">${p.ico}</span><span>${p.title}</span>
    </a>`)}`;
}

function App() {
  const cur = PAGES[route.value] ? route.value : "dashboard";
  const Page = PAGES[cur].comp;
  return html`<div class="shell pico">
    <aside class="side">
      <div class="brand"><span class="tick">▮▮</span>tts-hub</div>
      <${Nav} cls="nav-item" />
      <div class="spacer"></div>
      <div class="mono muted" style="font-size:11px;padding:0 10px">
        ${sseState.value === "open" ? "已连接" : "重连中…"}
      </div>
    </aside>
    <main class="main">
      <${Page} />
    </main>
    <nav class="tabbar"><${Nav} cls="" /></nav>
    <div class="toast-zone">
      ${toasts.value.map(t => html`<div class="toast ${t.isErr ? "err" : ""}" key=${t.id}>${t.msg}</div>`)}
    </div>
  </div>`;
}

connectSSE();
refreshVoices();
render(html`<${App} />`, document.getElementById("app"));
