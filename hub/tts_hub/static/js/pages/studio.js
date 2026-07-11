import { html, useState, useEffect, useMemo } from "../h.js";
import { api } from "../api.js";
import { engines, jobs, voices, toast, studioPreset, STATUS_LABEL } from "../store.js";
import { ParamForm } from "../components/ParamForm.js";
import { Player } from "../components/Player.js";
import { VoiceUpload } from "../components/VoiceUpload.js";

const SAMPLE = "在一个安静的夜晚,山间的风穿过松林,发出细碎而绵长的声音。";

function defaultsOf(schema) {
  const d = {};
  for (const s of schema || []) if (s.default != null) d[s.name] = s.default;
  return d;
}

export function Studio() {
  const list = engines.value;
  const [engineId, setEngineId] = useState(null);
  const [text, setText] = useState("");
  const [values, setValues] = useState({});
  const [voiceMode, setVoiceMode] = useState("direct");   // direct | clone
  const [voiceId, setVoiceId] = useState("");
  const [fmt, setFmt] = useState("wav");
  const [jobId, setJobId] = useState(null);
  const [showUpload, setShowUpload] = useState(false);

  // Hash query (#studio?engine=x) and History "载入 Studio" hand-off.
  useEffect(() => {
    const q = new URLSearchParams((location.hash.split("?")[1] || ""));
    if (q.get("engine")) setEngineId(q.get("engine"));
    const p = studioPreset.value;
    if (p) {
      studioPreset.value = null;
      setEngineId(p.engine);
      setText(p.text || "");
      if (p.params) setValues(p.params);
      if (p.voice_id) { setVoiceMode("clone"); setVoiceId(p.voice_id); }
    }
  }, []);

  const engine = list.find(e => e.id === engineId) || null;
  const caps = engine?.capabilities || null;
  const schema = useMemo(
    () => (caps?.params || []).filter(p => p.name !== "seed" || true), [caps]);
  const canClone = caps?.voice_modes?.includes("reference_audio");
  const hasPresets = caps?.voice_modes?.includes("preset_list") && caps?.voices?.length;
  const hasDescription = caps?.voice_modes?.includes("description");
  const cloneOnly = canClone && !hasPresets && !hasDescription;

  // Reset param values when switching engines; clone-only engines have no
  // "direct" mode to offer.
  useEffect(() => {
    setValues(defaultsOf(caps?.params));
    setVoiceMode(cloneOnly ? "clone" : "direct");
  }, [engineId, !!caps]);

  const job = jobId ? jobs.value[jobId] : null;
  const generating = job && ["queued", "starting_engine", "running"].includes(job.status);

  const generate = async () => {
    if (!engine) { toast("先选择一个引擎", true); return; }
    if (!text.trim()) { toast("输入要合成的文本", true); return; }
    if (voiceMode === "clone" && !voiceId) { toast("选择参考音,或先上传一个", true); return; }
    const params = { ...values };
    for (const k of Object.keys(params))
      if (params[k] === "" || params[k] == null) delete params[k];
    try {
      const res = await api.post("/api/generate", {
        engine: engine.id, text, params,
        voice_id: voiceMode === "clone" ? voiceId : null,
        response_format: fmt,
      });
      setJobId(res.job_id);
    } catch (err) { toast("提交失败:" + err.message, true); }
  };

  const maxChunk = caps?.max_chunk_chars || 0;

  return html`<div>
    <div class="page-head">
      <h2>生成</h2>
      <span class="sub">选引擎、写文本、听结果 — 长文本自动分块</span>
    </div>
    <div class="studio">
      <div class="card panel">
        <h4>输入</h4>
        <div class="field">
          <label>引擎</label>
          <select value=${engineId || ""} onChange=${e => setEngineId(e.target.value || null)}>
            <option value="">选择引擎…</option>
            ${list.map(e => html`<option value=${e.id}>
              ${e.title}${e.status !== "ready" ? `(${STATUS_LABEL[e.status] || e.status})` : ""}
            </option>`)}
          </select>
          ${engine && engine.status !== "ready" && html`<div class="hint">
            该引擎未在运行——提交生成时会自动启动(首次可能需要安装依赖/下载模型)。
          </div>`}
        </div>

        ${engine && (canClone || hasPresets || hasDescription) && html`<div class="field">
          <label>音色</label>
          ${canClone && !cloneOnly && html`<div class="seg" role="group" style="margin-bottom:8px">
            <button class=${voiceMode === "direct" ? "on" : ""}
                    onClick=${() => setVoiceMode("direct")}>直接生成</button>
            <button class=${voiceMode === "clone" ? "on" : ""}
                    onClick=${() => setVoiceMode("clone")}>参考音克隆</button>
          </div>`}
          ${cloneOnly && html`<div class="hint" style="margin-bottom:6px">该引擎仅支持参考音克隆。</div>`}
          ${voiceMode === "clone" ? html`
            <select value=${voiceId} onChange=${e => setVoiceId(e.target.value)}>
              <option value="">选择参考音…</option>
              ${voices.value.map(v => html`<option value=${v.id}>
                ${v.name}(${v.duration}s${v.transcript ? " · 有转录" : ""})
              </option>`)}
            </select>
            <div class="hint">
              <button class="link" onClick=${() => setShowUpload(true)}>+ 上传新参考音</button>
            </div>` : html`
            ${hasPresets && html`<select value=${values.voice || caps.voices[0].id}
                     onChange=${e => setValues({ ...values, voice: e.target.value })}>
              ${caps.voices.map(v => html`<option value=${v.id}>${v.label || v.id}</option>`)}
            </select>`}
            ${hasDescription && html`<input type="text" style="margin-top:8px"
              value=${values.control || ""} placeholder="用一句话描述音色(可选),如:温柔的年轻女声,语速稍慢"
              onInput=${e => setValues({ ...values, control: e.target.value })} />`}`}
        </div>`}

        <div class="field">
          <label>文本 <span class="muted mono" style="font-size:11px">
            ${text.length} 字${maxChunk && text.length > maxChunk
              ? ` · 将分成 ~${Math.ceil(text.length / maxChunk)} 块` : ""}</span></label>
          <textarea value=${text} onInput=${e => setText(e.target.value)}
                    placeholder=${SAMPLE}></textarea>
        </div>

        ${schema.length > 0 && html`<details>
          <summary style="cursor:pointer;font-size:13px;color:var(--text-dim);margin-bottom:10px">参数</summary>
          <${ParamForm} schema=${schema} values=${values} onChange=${setValues} />
        </details>`}

        <div class="ecard-actions" style="padding:8px 0 0">
          <button class="btn primary" disabled=${generating} onClick=${generate}>
            ${generating ? "生成中…" : "生成语音"}
          </button>
          <div class="seg" role="group">
            <button class=${fmt === "wav" ? "on" : ""} onClick=${() => setFmt("wav")}>wav</button>
            <button class=${fmt === "mp3" ? "on" : ""} onClick=${() => setFmt("mp3")}>mp3</button>
          </div>
        </div>
      </div>

      <div class="card panel">
        <h4>结果</h4>
        ${!job && html`<div class="empty"><span class="big mono">♪</span>生成结果会出现在这里</div>`}
        ${job && generating && html`<div>
          <div class="progress-row">
            <div class="progress-track">
              <div class="progress-fill" style="transform:scaleX(${job.progress || 0.02})"></div>
            </div>
            <span class="mono muted">${job.chunks_done}/${job.chunks_total || "?"}</span>
            <button class="btn sm" onClick=${() => api.post(`/api/jobs/${job.id}/cancel`)}>取消</button>
          </div>
          <p class="muted" style="font-size:13px">
            ${job.status === "starting_engine" ? "正在启动引擎(首次启动需加载模型)…" : "正在合成…"}
          </p>
        </div>`}
        ${job?.status === "error" && html`<div class="ecard-status" style="padding:0">
          <span class="err">失败:${job.error}</span></div>`}
        ${job?.status === "cancelled" && html`<p class="muted">已取消。</p>`}
        ${job?.status === "done" && html`<div>
          <${Player} src=${`/api/jobs/${job.id}/audio`}
                     downloadName=${`${job.engine}-${job.id}.${job.format}`} />
          <div class="result-meta">
            <span>时长 <b>${job.duration}s</b></span>
            <span>RTF <b>${job.rtf ?? "—"}</b></span>
            <span>${job.sample_rate} Hz</span>
            <span>${job.format}</span>
          </div>
          <p class="muted" style="font-size:12.5px">已自动存入历史。</p>
        </div>`}
      </div>
    </div>
    ${showUpload && html`<${VoiceUpload}
      onDone=${(vid) => { if (vid) setVoiceId(vid); }}
      onClose=${() => setShowUpload(false)} />`}
  </div>`;
}
