import { html, useState, useEffect } from "../h.js";
import { api } from "../api.js";
import { toast, studioPreset, fmtMB, jobs } from "../store.js";

export function History() {
  const [rows, setRows] = useState(null);
  const load = () => api.get("/api/history?limit=100").then(setRows)
    .catch(err => toast(err.message, true));
  useEffect(() => { load(); }, []);
  // Refresh when a job completes while this page is open.
  useEffect(() => {
    const done = Object.values(jobs.value).some(j => j.status === "done");
    if (done && rows !== null) load();
  }, [Object.values(jobs.value).filter(j => j.status === "done").length]);

  const del = async (r) => {
    if (!confirm("删除这条生成记录及音频文件?")) return;
    try { await api.del(`/api/history/${r.id}`); load(); }
    catch (err) { toast(err.message, true); }
  };

  const reuse = async (r) => {
    const full = await api.get(`/api/history/${r.id}`);
    studioPreset.value = {
      engine: full.engine, text: full.text,
      params: JSON.parse(full.params || "{}"),
      voice_id: full.voice_id || null,
    };
    location.hash = "#studio";
  };

  if (rows === null) return html`<div class="page-head"><h2>历史</h2></div>`;
  return html`<div>
    <div class="page-head">
      <h2>历史</h2>
      <span class="sub">${rows.length} 条生成记录</span>
    </div>
    ${rows.length ? html`<div class="card tbl-wrap"><table class="tbl">
      <thead><tr>
        <th>时间</th><th>引擎</th><th>文本</th><th>时长</th><th>RTF</th>
        <th>试听</th><th></th>
      </tr></thead>
      <tbody>${rows.map(r => html`<tr key=${r.id}>
        <td class="mono">${(r.created_at || "").replace("T", " ").slice(5, 16)}</td>
        <td><span class="badge">${r.engine}</span>
            ${r.voice_mode === "clone" ? html` <span class="badge">克隆</span>` : ""}</td>
        <td class="txt-cell" title=${r.text_preview}>${r.text_preview}</td>
        <td class="mono">${r.duration}s</td>
        <td class="mono">${r.rtf ?? "—"}</td>
        <td><audio class="inline" controls preload="none"
                   src=${`/api/history/${r.id}/audio`}></audio></td>
        <td style="text-align:right;white-space:nowrap">
          <a class="btn sm ghost" href=${`/api/history/${r.id}/audio?download=true`}
             download=${`${r.engine}-${r.id}.${r.format}`}>下载</a>
          <button class="btn sm ghost" onClick=${() => reuse(r)}>载入生成页</button>
          <button class="btn sm ghost danger" onClick=${() => del(r)}>删除</button>
        </td>
      </tr>`)}</tbody>
    </table></div>` : html`<div class="card empty">
      <span class="big mono">≡</span>还没有生成记录——去「生成」页试试。
    </div>`}
  </div>`;
}
