import { html, useState } from "../h.js";
import { api } from "../api.js";
import { dialog, toast, refreshVoices } from "../store.js";

const close = () => { dialog.value = null; };

function Confirm({ d }) {
  return html`<div class="dialog elev-lg" role="dialog" aria-modal="true">
    <div class="dialog-title">${d.title}</div>
    <div class="dialog-body">${d.body}</div>
    <div class="dialog-actions">
      <button class="btn btn-secondary" style="min-height:42px" onClick=${close}>Cancel</button>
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
        ? `Uploaded with notes: ${res.warnings[0]}`
        : `Voice "${name.trim() || file.name}" uploaded`);
    } catch (err) {
      toast("Upload failed: " + err.message);
    } finally { setBusy(false); }
  };

  return html`<div class="dialog elev-lg" role="dialog" aria-modal="true" style="width:min(480px, 100%)">
    <div class="dialog-title">Upload a reference voice</div>
    <div class="field"><label>Audio file (3–30 s recommended — wav, mp3, m4a…)</label>
      <input type="file" accept="audio/*,.m4a,.webm"
             style="width:100%; padding:10px; border:1.5px dashed var(--color-divider); border-radius:18px; background:var(--color-neutral-100)"
             onChange=${ev => setFile(ev.target.files[0] || null)} />
    </div>
    ${file && html`<div style="font-size:12.5px; color:var(--color-accent-2-700)">✓ ${file.name}</div>`}
    <div class="field"><label>Name</label>
      <input class="input" placeholder="e.g. Narrator — Ming" value=${name}
             onInput=${ev => setName(ev.target.value)} />
    </div>
    <div class="field"><label>Transcript (optional but strongly recommended)</label>
      <textarea class="input" style="min-height:70px; border-radius:18px"
                placeholder="Exactly what is said in the clip…"
                value=${transcript} onInput=${ev => setTranscript(ev.target.value)}></textarea>
    </div>
    <div style="font-size:12px; color:var(--color-neutral-600); line-height:1.55">
      A transcript markedly improves clone similarity. Some engines
      (Qwen3-TTS, F5-TTS) refuse to clone without one.
    </div>
    <div class="dialog-actions">
      <button class="btn btn-secondary" style="min-height:42px" onClick=${close}>Cancel</button>
      <button class="btn btn-primary" style="min-height:42px"
              disabled=${!file || busy} onClick=${doUpload}>
        ${busy ? "Uploading…" : "Upload & check"}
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
      toast("Saved as a reference voice — its transcript is the generated text");
    } catch (err) { toast(err.message); }
    finally { setBusy(false); }
  };
  return html`<div class="dialog elev-lg" role="dialog" aria-modal="true">
    <div class="dialog-title">Save as reference voice</div>
    <div class="dialog-body">
      The generated audio becomes a reference voice, with the generated text
      as its transcript — ready for cloning with any engine.
    </div>
    <div class="field"><label>Name</label>
      <input class="input" placeholder="e.g. ${d.engine} narrator" value=${name}
             onInput=${ev => setName(ev.target.value)} />
    </div>
    <div class="dialog-actions">
      <button class="btn btn-secondary" style="min-height:42px" onClick=${close}>Cancel</button>
      <button class="btn btn-primary" style="min-height:42px" disabled=${busy} onClick=${save}>
        ${busy ? "Saving…" : "Save voice"}
      </button>
    </div>
  </div>`;
}

function Help() {
  const Step = (n, body) => html`<div class="help-step">
    <span class="num-badge">${n}</span><span>${body}</span>
  </div>`;
  return html`<div class="dialog elev-lg" role="dialog" aria-modal="true" style="width:min(520px, 100%)">
    <div class="dialog-title">Adding an engine</div>
    <div class="dialog-body" style="display:flex; flex-direction:column; gap:12px">
      ${Step(1, html`Create a folder under <span class="mono">engines/&lt;name&gt;/</span> — copy
        <span class="mono">engines/fake/</span> as a template.`)}
      ${Step(2, html`Add an <span class="mono">engine.toml</span> (name, port, python version,
        adapter module), a <span class="mono">pyproject.toml</span> with the engine's
        dependencies, and an <span class="mono">adapter.py</span> with
        <span class="mono">load()</span> / <span class="mono">synthesize()</span>.`)}
      ${Step(3, html`Hit <strong>Rescan</strong>. The engine appears stopped; the first Start
        installs its dependencies and downloads models — that can take a few minutes.`)}
      ${Step(4, html`Once ready, it reports its own capabilities — Studio's form adapts
        automatically, no UI change needed.`)}
      <div style="font-size:12.5px; color:var(--color-neutral-600)">
        To remove an engine, delete its folder and rescan. To hide one without deleting
        files, use <strong>Disable engine</strong> in its configuration.
      </div>
    </div>
    <div class="dialog-actions">
      <button class="btn btn-primary" style="min-height:42px" onClick=${close}>Got it</button>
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
