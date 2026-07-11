import { html, useState, useEffect } from "../h.js";
import { api } from "../api.js";
import { voices, refreshVoices, toast } from "../store.js";
import { VoiceUpload } from "../components/VoiceUpload.js";

export function Voices() {
  const [showUpload, setShowUpload] = useState(false);
  useEffect(() => { refreshVoices(); }, []);

  const del = async (v) => {
    if (!confirm(`删除参考音「${v.name}」?`)) return;
    try { await api.del(`/api/voices/${v.id}`); await refreshVoices(); }
    catch (err) { toast(err.message, true); }
  };

  const list = voices.value;
  return html`<div>
    <div class="page-head">
      <h2>参考音</h2>
      <span class="sub">克隆用的语音库 — 上传一次,处处复用</span>
      <span style="flex:1"></span>
      <button class="btn primary" onClick=${() => setShowUpload(true)}>上传参考音</button>
    </div>
    ${list.length ? html`<div class="card tbl-wrap"><table class="tbl">
      <thead><tr>
        <th>名称</th><th>时长</th><th>采样率</th><th>转录</th><th>试听</th><th></th>
      </tr></thead>
      <tbody>${list.map(v => html`<tr key=${v.id}>
        <td>${v.name}</td>
        <td class="mono">${v.duration}s</td>
        <td class="mono">${v.sample_rate} Hz</td>
        <td class="txt-cell muted" title=${v.transcript || ""}>${v.transcript || "—"}</td>
        <td><audio class="inline" controls preload="none"
                   src=${`/api/voices/${v.id}/audio`}></audio></td>
        <td style="text-align:right">
          <a class="btn sm ghost" href="#studio">去克隆</a>
          <button class="btn sm ghost danger" onClick=${() => del(v)}>删除</button>
        </td>
      </tr>`)}</tbody>
    </table></div>` : html`<div class="card empty">
      <span class="big mono">♪</span>
      还没有参考音。上传一段 3–30 秒的干净人声,即可在支持克隆的引擎里复刻这个音色。
    </div>`}
    ${showUpload && html`<${VoiceUpload} onClose=${() => setShowUpload(false)} />`}
  </div>`;
}
