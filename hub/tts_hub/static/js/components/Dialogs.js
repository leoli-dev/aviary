import { html, useState } from "../h.js";
import { api } from "../api.js";
import { t, tBackend } from "../i18n.js";
import { dialog, toast, refreshVoices } from "../store.js";

const close = () => { dialog.value = null; };

function Confirm({ d }) {
  return html`<div class="dialog elev-lg" role="dialog" aria-modal="true">
    <div class="dialog-title">${d.title}</div>
    <div class="dialog-body">${d.body}</div>
    <div class="dialog-actions">
      <button class="btn btn-secondary" style="min-height:42px" onClick=${close}>${t("common.cancel")}</button>
      <button class="btn btn-primary" style="min-height:42px" onClick=${d.fn}>${d.cta}</button>
    </div>
  </div>`;
}

function Upload() {
  const [file, setFile] = useState(null);
  const [name, setName] = useState("");
  const [transcript, setTranscript] = useState("");
  const [busy, setBusy] = useState(false);

  const doUpload = async () => {
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("name", name.trim() || file.name.replace(/\.[^.]+$/, ""));
      if (transcript.trim()) fd.append("transcript", transcript.trim());
      const res = await api.upload("/api/voices", fd);
      await refreshVoices();
      close();
      toast(res.warnings?.length
        ? t("dlg.uploadedWithNotes", { note: tBackend(res.warnings[0]) })
        : t("dlg.uploadedToast", { name: name.trim() || file.name }));
    } catch (err) {
      toast(t("dlg.uploadFailed", { msg: err.message }));
    } finally { setBusy(false); }
  };

  return html`<div class="dialog elev-lg" role="dialog" aria-modal="true" style="width:min(480px, 100%)">
    <div class="dialog-title">${t("dlg.uploadTitle")}</div>
    <div class="field"><label>${t("dlg.audioFile")}</label>
      <input type="file" accept="audio/*,.m4a,.webm"
             style="width:100%; padding:10px; border:1.5px dashed var(--color-divider); border-radius:18px; background:var(--color-neutral-100)"
             onChange=${ev => setFile(ev.target.files[0] || null)} />
    </div>
    ${file && html`<div style="font-size:12.5px; color:var(--color-accent-2-700)">✓ ${file.name}</div>`}
    <div class="field"><label>${t("dlg.name")}</label>
      <input class="input" placeholder=${t("dlg.namePh")} value=${name}
             onInput=${ev => setName(ev.target.value)} />
    </div>
    <div class="field"><label>${t("dlg.transcript")}</label>
      <textarea class="input" style="min-height:70px; border-radius:18px"
                placeholder=${t("dlg.transcriptPh")}
                value=${transcript} onInput=${ev => setTranscript(ev.target.value)}></textarea>
    </div>
    <div style="font-size:12px; color:var(--color-neutral-600); line-height:1.55">
      ${t("dlg.transcriptNote")}
    </div>
    <div class="dialog-actions">
      <button class="btn btn-secondary" style="min-height:42px" onClick=${close}>${t("common.cancel")}</button>
      <button class="btn btn-primary" style="min-height:42px"
              disabled=${!file || busy} onClick=${doUpload}>
        ${busy ? t("dlg.uploading") : t("dlg.uploadCta")}
      </button>
    </div>
  </div>`;
}

function SaveVoice({ d }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api.post(`/api/history/${d.jobId}/save_voice`, { name: name.trim() });
      await refreshVoices();
      close();
      toast(t("dlg.savedVoiceToast"));
    } catch (err) { toast(err.message); }
    finally { setBusy(false); }
  };
  return html`<div class="dialog elev-lg" role="dialog" aria-modal="true">
    <div class="dialog-title">${t("dlg.saveVoiceTitle")}</div>
    <div class="dialog-body">
      ${t("dlg.saveVoiceBody")}
    </div>
    <div class="field"><label>${t("dlg.name")}</label>
      <input class="input" placeholder=${t("dlg.saveVoicePh", { engine: d.engine })} value=${name}
             onInput=${ev => setName(ev.target.value)} />
    </div>
    <div class="dialog-actions">
      <button class="btn btn-secondary" style="min-height:42px" onClick=${close}>${t("common.cancel")}</button>
      <button class="btn btn-primary" style="min-height:42px" disabled=${busy} onClick=${save}>
        ${busy ? t("dlg.saving") : t("dlg.saveVoiceCta")}
      </button>
    </div>
  </div>`;
}

function Help() {
  const Step = (n, body) => html`<div class="help-step">
    <span class="num-badge">${n}</span><span>${body}</span>
  </div>`;
  return html`<div class="dialog elev-lg" role="dialog" aria-modal="true" style="width:min(520px, 100%)">
    <div class="dialog-title">${t("dlg.helpTitle")}</div>
    <div class="dialog-body" style="display:flex; flex-direction:column; gap:12px">
      ${Step(1, t("dlg.helpStep1"))}
      ${Step(2, t("dlg.helpStep2"))}
      ${Step(3, t("dlg.helpStep3"))}
      ${Step(4, t("dlg.helpStep4"))}
      <div style="font-size:12.5px; color:var(--color-neutral-600)">
        ${t("dlg.helpRemove")}
      </div>
    </div>
    <div class="dialog-actions">
      <button class="btn btn-primary" style="min-height:42px" onClick=${close}>${t("dlg.gotIt")}</button>
    </div>
  </div>`;
}

export function DialogRoot() {
  const d = dialog.value;
  if (!d) return null;
  return html`<div class="dialog-backdrop" onClick=${ev => { if (ev.target === ev.currentTarget) close(); }}>
    ${d.type === "confirm" && html`<${Confirm} d=${d} />`}
    ${d.type === "upload" && html`<${Upload} />`}
    ${d.type === "saveVoice" && html`<${SaveVoice} d=${d} />`}
    ${d.type === "help" && html`<${Help} />`}
  </div>`;
}
