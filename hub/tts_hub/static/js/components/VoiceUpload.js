import { html, useState, useRef } from "../h.js";
import { api } from "../api.js";
import { refreshVoices, toast } from "../store.js";

// Shared upload dialog (Voices page + Studio's "上传新参考" shortcut).
// File upload is the primary path; mic recording is a progressive
// enhancement elsewhere — plain LAN HTTP has no getUserMedia.
export function VoiceUpload({ onDone, onClose }) {
  const [name, setName] = useState("");
  const [transcript, setTranscript] = useState("");
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [warnings, setWarnings] = useState(null);
  const dlgRef = useRef(null);

  const submit = async () => {
    if (!file) { toast("请选择音频文件", true); return; }
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("name", name || file.name.replace(/\.[^.]+$/, ""));
      if (transcript.trim()) fd.append("transcript", transcript.trim());
      const res = await api.upload("/api/voices", fd);
      await refreshVoices();
      if (res.warnings?.length) setWarnings(res.warnings);
      else { toast(`参考音「${name || file.name}」已上传`); onDone?.(res.voice_id); }
    } catch (err) {
      toast("上传失败:" + err.message, true);
    } finally {
      setBusy(false);
    }
  };

  return html`<dialog class="modal pico" open ref=${dlgRef}>
    <h3 style="margin-top:0">上传参考音频</h3>
    ${warnings ? html`
      <p>已上传,但有几点提醒:</p>
      <ul class="warn-list">${warnings.map(w => html`<li>${w}</li>`)}</ul>
      <div class="ecard-actions" style="padding:14px 0 0">
        <button class="btn primary" onClick=${() => { onDone?.(); onClose(); }}>知道了</button>
      </div>` : html`
      <div class="field">
        <label>音频文件(wav / mp3 / m4a / webm)</label>
        <input type="file" accept="audio/*,.m4a,.webm"
               onChange=${e => setFile(e.target.files[0] || null)} />
        <div class="hint">建议 3–30 秒、干净无底噪的单人语音;iPhone 可用语音备忘录录制后共享文件</div>
      </div>
      <div class="field">
        <label>名称</label>
        <input type="text" value=${name} onInput=${e => setName(e.target.value)}
               placeholder=${file ? file.name.replace(/\.[^.]+$/, "") : "例:小说旁白·女"} />
      </div>
      <div class="field">
        <label>转录文本(可选,能明显提升克隆保真)</label>
        <textarea style="min-height:70px" value=${transcript}
                  onInput=${e => setTranscript(e.target.value)}
                  placeholder="参考音频里说的原话"></textarea>
      </div>
      <div class="ecard-actions" style="padding:6px 0 0">
        <button class="btn primary" disabled=${busy} onClick=${submit}>
          ${busy ? "上传中…" : "上传"}
        </button>
        <button class="btn ghost" onClick=${onClose}>取消</button>
      </div>`}
  </dialog>`;
}
