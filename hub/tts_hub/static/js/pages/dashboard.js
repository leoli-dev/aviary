import { html } from "../h.js";
import { engines, jobs, fmtMB } from "../store.js";
import { EngineCard } from "../components/EngineCard.js";

export function Dashboard() {
  const list = engines.value;
  const running = list.filter(e => e.status === "ready").length;
  const totalRss = list.reduce((s, e) => s + (e.rss || 0), 0);
  const activeJobs = Object.values(jobs.value)
    .filter(j => ["queued", "starting_engine", "running"].includes(j.status)).length;

  return html`<div>
    <div class="page-head">
      <h2>引擎</h2>
      <span class="sub">${list.length} 个已发现 · engines/ 目录即插即用</span>
    </div>
    <div class="overview">
      <div class="ov-item"><span class="k">运行中</span><span class="v">${running} / ${list.length}</span></div>
      <div class="ov-item"><span class="k">占用内存</span><span class="v">${fmtMB(totalRss)}</span></div>
      <div class="ov-item"><span class="k">生成队列</span><span class="v">${activeJobs}</span></div>
    </div>
    ${list.length
      ? html`<div class="grid">${list.map(e => html`<${EngineCard} e=${e} key=${e.id} />`)}</div>`
      : html`<div class="card empty">
          <span class="big mono">:(</span>
          还没有发现引擎——在 engines/ 下新建目录并放一份 engine.toml,然后在设置页点「重新扫描」。
        </div>`}
  </div>`;
}
