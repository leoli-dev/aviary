import { html, useState, useEffect, useMemo } from "../h.js";
import { api } from "../api.js";
import { engines, jobs, voices, toast, studioPreset, dialog, fmtDur, STATUS, go } from "../store.js";
import * as player from "../player.js";
import { IcStudio, IcClock, IcInfo, IcWarn, IcDownload, IcPlay, IcPause } from "../icons.js";

const MODE_LABEL = {
  preset: "Preset voice", describe: "Describe it", clone: "Clone a reference",
};

function modesOf(caps) {
  if (!caps) return [];
  const m = [];
  if (caps.voice_modes?.includes("preset_list") && caps.voices?.length) m.push("preset");
  if (caps.voice_modes?.includes("description")) m.push("describe");
  if (caps.voice_modes?.includes("reference_audio")) m.push("clone");
  return m;
}

function defaultsOf(schema) {
  const d = {};
  for (const s of schema || []) if (s.default != null) d[s.name] = s.default;
  return d;
}

function ResultCard({ jobId }) {
  const j = jobs.value[jobId];
  if (!j) return null;
  const eng = engines.value.find(e => e.id === j.engine);
  const url = `/api/jobs/${jobId}/audio`;
  const key = "result:" + jobId;
  const isPlaying = player.playing.value === key;
  const frac = isPlaying && player.dur.value ? player.pos.value / player.dur.value : 0;

  const running = ["queued", "starting_engine", "running"].includes(j.status);
  if (running) {
    return html`<div class="card elev-md" style="padding:18px 20px; gap:10px">
      <div style="display:flex; align-items:center; gap:9px">
        <span class="status-dot pulse" style="width:9px; height:9px; background:var(--color-accent)"></span>
        <span style="font-family:var(--font-heading); font-size:16px; flex:1">
          ${eng?.title || j.engine}
          ${j.status === "starting_engine" ? " — starting engine" : " — synthesizing"}
        </span>
        <button class="btn btn-ghost" style="min-height:36px"
                onClick=${() => api.post(`/api/jobs/${jobId}/cancel`)}>Cancel</button>
      </div>
      <div class="progress-track">
        <div class="progress-fill" style="transform:scaleX(${j.progress || 0.03})"></div>
      </div>
      <div style="font-size:12.5px; color:var(--color-neutral-600)">
        ${j.status === "starting_engine"
          ? "Booting the engine — a first run may download models and take a few minutes."
          : `Chunk ${j.chunks_done} of ${j.chunks_total || "?"}`}
      </div>
    </div>`;
  }
  if (j.status === "error") {
    return html`<div class="card elev-sm" style="padding:16px 18px">
      <div class="notice notice-warn"><${IcWarn} size=${15} /><span>${eng?.title || j.engine}: ${j.error}</span></div>
    </div>`;
  }
  if (j.status === "cancelled") return null;

  const saveVoice = () => { dialog.value = { type: "saveVoice", jobId, engine: j.engine }; };

  return html`<div class="card elev-sm" style="padding:16px 18px; gap:10px">
    <div style="display:flex; align-items:center; gap:9px; flex-wrap:wrap">
      <span style="font-family:var(--font-heading); font-size:15.5px; flex:1; min-width:110px">
        ${eng?.title || j.engine}</span>
      <span class="tag tag-accent-2">RTF ${j.rtf ?? "—"}</span>
      ${j.voice_id && html`<span class="tag tag-accent">clone</span>`}
    </div>
    <div style="font-size:12px; color:var(--color-neutral-600); overflow:hidden; text-overflow:ellipsis; white-space:nowrap">
      "${j.text_preview}"</div>
    <div style="display:flex; align-items:center; gap:11px">
      <button class="play-btn" title="Play / pause" onClick=${() => player.toggle(key, url)}>
        ${isPlaying ? html`<${IcPause} />` : html`<${IcPlay} />`}
      </button>
      <div style="flex:1">
        <div class="seek-track" onClick=${ev => {
          if (!isPlaying) return;
          const r = ev.currentTarget.getBoundingClientRect();
          player.seekTo((ev.clientX - r.left) / r.width);
        }}>
          <div class="seek-fill" style="transform:scaleX(${frac})"></div>
        </div>
        <div class="seek-meta">
          <span style="flex:1">${isPlaying ? player.fmtTime(player.pos.value) : "0:00"}</span>
          <span>${fmtDur(j.duration)} · ${j.sample_rate ? (j.sample_rate / 1000) + " kHz" : ""}</span>
        </div>
      </div>
    </div>
    <div style="display:flex; gap:8px; flex-wrap:wrap">
      <a class="btn btn-secondary" style="min-height:38px; font-size:12px"
         href="${url}?download=true" download="${j.engine}-${jobId}.${j.format}">
        <${IcDownload} size=${13} /> ${j.engine}-${jobId.slice(0, 4)}.${j.format}
      </a>
      <button class="btn btn-ghost" style="min-height:38px; font-size:12px" onClick=${saveVoice}>
        Save as reference voice
      </button>
    </div>
  </div>`;
}

export function Studio() {
  const list = engines.value.filter(e => e.enabled !== false);
  const [sel, setSel] = useState(null);
  const [compare, setCompare] = useState(false);
  const [compareSel, setCompareSel] = useState([]);
  const [mode, setMode] = useState(null);          // preset|describe|clone|null
  const [presetVoice, setPresetVoice] = useState("");
  const [describeText, setDescribeText] = useState("");
  const [voiceId, setVoiceId] = useState("");
  const [values, setValues] = useState({});
  const [text, setText] = useState("");
  const [fmt, setFmt] = useState("wav");
  const [resultIds, setResultIds] = useState([]);

  // Hash query + History hand-off.
  useEffect(() => {
    const q = new URLSearchParams(location.hash.split("?")[1] || "");
    if (q.get("engine")) setSel(q.get("engine"));
    if (q.get("voice")) { setMode("clone"); setVoiceId(q.get("voice")); }
    const p = studioPreset.value;
    if (p) {
      studioPreset.value = null;
      setSel(p.engine);
      setText(p.text || "");
      if (p.params) setValues(p.params);
      if (p.voice_id) { setMode("clone"); setVoiceId(p.voice_id); }
    }
  }, []);

  const engine = list.find(e => e.id === sel) || null;
  const caps = engine?.capabilities || null;
  const modes = useMemo(() => modesOf(caps), [caps]);
  const cloneOnly = modes.length === 1 && modes[0] === "clone";
  const activeMode = mode && (modes.includes(mode) || mode === "default") ? mode
    : (cloneOnly ? "clone" : (modes[0] || "default"));

  useEffect(() => {
    if (!engine) return;
    setValues(defaultsOf(caps?.params));
    setMode(cloneOnly ? "clone" : null);
    if (caps?.voices?.length) setPresetVoice(caps.voices[0].id);
  }, [sel, !!caps]);

  const selVoice = voices.value.find(v => v.id === voiceId);
  const targets = compare ? compareSel : (sel ? [sel] : []);

  // Mirror of the design's genBlock validation.
  const blockReason = (() => {
    if (!targets.length) return "Pick an engine first.";
    if (!text.trim()) return "Enter some text first.";
    for (const id of targets) {
      const e = list.find(x => x.id === id);
      const em = modesOf(e?.capabilities);
      const eCloneOnly = em.length === 1 && em[0] === "clone";
      const usingClone = activeMode === "clone" || eCloneOnly;
      if (usingClone) {
        if (!voiceId) return `${e?.title || id} needs a reference voice — pick one below.`;
        if (e?.capabilities?.requires_ref_text && selVoice && !selVoice.transcript)
          return `${selVoice.name} has no transcript, and ${e.title} requires one to clone. Add a transcript or pick another voice.`;
      }
    }
    return null;
  })();

  const generating = resultIds.some(id =>
    ["queued", "starting_engine", "running"].includes(jobs.value[id]?.status));

  const generate = async () => {
    if (blockReason) { toast(blockReason); return; }
    const params = { ...values };
    for (const k of Object.keys(params))
      if (params[k] === "" || params[k] == null) delete params[k];
    if (activeMode === "preset" && presetVoice) params.voice = presetVoice;
    if (activeMode === "describe" && describeText.trim()) params.control = describeText.trim();
    const useClone = activeMode === "clone";
    const ids = [];
    for (const id of targets) {
      try {
        const body = compare
          ? { engine: id, text, params: {}, voice_id: useClone ? voiceId : null, response_format: fmt }
          : { engine: id, text, params, voice_id: useClone ? voiceId : null, response_format: fmt };
        const res = await api.post("/api/generate", body);
        ids.push(res.job_id);
      } catch (err) { toast(`${id}: ${err.message}`); }
    }
    setResultIds(prev => [...ids, ...prev].slice(0, 6));
  };

  const chip = (e) => {
    const picked = compare ? compareSel.includes(e.id) : sel === e.id;
    const st = STATUS[e.status] || STATUS.stopped;
    const note = e.status === "ready" ? ""
      : e.status === "installing" ? "installing…"
      : e.status === "starting" ? "starting…" : "auto-starts";
    const pick = () => {
      if (compare) {
        setCompareSel(cs => cs.includes(e.id) ? cs.filter(x => x !== e.id) : [...cs, e.id]);
      } else setSel(e.id);
    };
    return html`<button class="chip ${picked ? "on" : ""}" key=${e.id} onClick=${pick}>
      <span class="chip-dot" style="background:${st.dot}"></span>
      ${e.title}
      ${note && html`<span class="note">${note}</span>`}
    </button>`;
  };

  const coldNames = targets
    .map(id => list.find(e => e.id === id))
    .filter(e => e && e.status !== "ready")
    .map(e => e.title);

  const schema = caps?.params || [];
  const maxChunk = caps?.max_chunk_chars || 0;
  const charInfo = `${text.length} chars` + (maxChunk && text.length > maxChunk
    ? ` · ~${Math.ceil(text.length / maxChunk)} chunks` : "");

  return html`<div>
    <div class="page-head">
      <div class="lead">
        <h2>Studio</h2>
        <p class="text-muted">Pick an engine, shape a voice, generate.</p>
      </div>
      <label class="seg" style="cursor:pointer">
        <span class="seg-opt"><input type="checkbox" checked=${!compare}
          onChange=${() => setCompare(false)} />Single</span>
        <span class="seg-opt"><input type="checkbox" checked=${compare}
          onChange=${() => { setCompare(true); if (sel && !compareSel.length) setCompareSel([sel]); }} />A/B compare</span>
      </label>
    </div>

    <div class="studio-grid">
      <div style="display:flex; flex-direction:column; gap:18px; min-width:0">

        <div class="card elev-sm" style="padding:18px 20px; gap:12px">
          <div class="kicker">${compare ? "Engines to compare" : "Engine"}</div>
          <div style="display:flex; flex-wrap:wrap; gap:9px">${list.map(chip)}</div>
          ${coldNames.length > 0 && html`
            <div style="font-size:12.5px; color:var(--color-neutral-600); display:flex; gap:7px; align-items:center">
              <${IcClock} size=${14} />
              ${coldNames.join(", ")} will start automatically — a first run can take a few minutes.
            </div>`}
        </div>

        ${!compare && engine && html`
        <div class="card elev-sm" style="padding:18px 20px; gap:14px">
          <div class="kicker">Voice</div>
          ${cloneOnly && html`
            <div class="notice notice-info">
              <${IcInfo} size=${15} />
              ${engine.title} only supports cloning — pick a reference voice.
            </div>`}
          ${modes.length > 1 && html`
            <div style="display:flex; flex-wrap:wrap; gap:8px">
              ${modes.map(m => html`
                <button class="chip chip-sm ${activeMode === m ? "on" : ""}" key=${m}
                        onClick=${() => setMode(m)}>${MODE_LABEL[m]}</button>`)}
            </div>`}

          ${activeMode === "preset" && caps?.voices?.length > 0 && html`
            <div class="field"><label>Preset voice</label>
              <select class="input" value=${presetVoice}
                      onChange=${ev => setPresetVoice(ev.target.value)}>
                ${caps.voices.map(v => html`<option value=${v.id}>${v.label || v.id}</option>`)}
              </select>
            </div>`}

          ${activeMode === "describe" && html`
            <div class="field"><label>Describe the voice in a sentence</label>
              <input class="input" placeholder="e.g. a gentle young woman, slightly breathy, unhurried"
                     value=${describeText} onInput=${ev => setDescribeText(ev.target.value)} />
            </div>`}

          ${activeMode === "clone" && html`
            <div style="display:flex; flex-direction:column; gap:8px">
              <div style="display:flex; align-items:center">
                <label style="font-size:12px; color:var(--color-neutral-600); flex:1">Reference voice to clone</label>
                <button class="btn btn-ghost" style="font-size:12px" onClick=${() => go("voices")}>Manage voices</button>
              </div>
              ${voices.value.length ? voices.value.map(v => html`
                <button class="voice-opt ${voiceId === v.id ? "on" : ""}" key=${v.id}
                        onClick=${() => setVoiceId(v.id)}>
                  <span class="ring"></span>
                  <span style="flex:1; min-width:0">
                    <span class="vname">${v.name}</span>
                    <span class="vmeta">${v.duration}s · ${(v.sample_rate / 1000).toFixed(1)} kHz${v.transcript ? " · transcript ✓" : ""}</span>
                  </span>
                  ${!v.transcript && html`<span class="tag tag-accent" style="flex:none">no transcript</span>`}
                </button>`) : html`
                <div class="dashed-empty" style="padding:18px">
                  No reference voices yet — upload one on the Voices page.
                </div>`}
              ${caps?.requires_ref_text && selVoice && !selVoice.transcript && html`
                <div class="notice notice-warn" style="font-size:12.5px">
                  <${IcWarn} size=${14} />
                  ${selVoice.name} has no transcript — ${engine.title} requires one to clone.
                </div>`}
            </div>`}
        </div>`}

        ${compare && html`
        <div class="card elev-sm" style="padding:18px 20px; gap:12px">
          <div class="kicker">Voice</div>
          <div style="font-size:13px; color:var(--color-neutral-600)">
            Same text goes to every selected engine with its defaults.
            Pick a reference voice to clone with all of them (optional):
          </div>
          <select class="input" value=${voiceId} onChange=${ev => {
            setVoiceId(ev.target.value);
            setMode(ev.target.value ? "clone" : null);
          }}>
            <option value="">No reference — engine defaults</option>
            ${voices.value.map(v => html`
              <option value=${v.id}>${v.name} (${v.duration}s${v.transcript ? " · transcript" : ""})</option>`)}
          </select>
        </div>`}

        ${!compare && schema.length > 0 && html`
        <div class="card elev-sm" style="padding:18px 20px; gap:14px">
          <div class="kicker">Parameters — reported by ${engine.title}</div>
          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(230px, 1fr)); gap:16px 22px">
            ${schema.map(p => {
              const v = values[p.name] ?? p.default ?? "";
              const set = val => setValues({ ...values, [p.name]: val });
              return html`<div key=${p.name}>
                <div class="param-head">
                  <label>${p.label || p.name}</label>
                  <span class="pval">${v === "" || v == null ? "—" : v}</span>
                </div>
                ${(p.type === "float" || p.type === "int") && p.min != null && p.max != null ? html`
                  <input type="range" style="width:100%; display:block"
                         min=${p.min} max=${p.max} step=${p.step ?? (p.type === "int" ? 1 : 0.05)}
                         value=${v === "" ? p.default : v}
                         onInput=${ev => set(Number(ev.target.value))} />`
                : p.type === "enum" && p.choices?.length ? html`
                  <select class="input" style="height:36px" value=${v}
                          onChange=${ev => set(ev.target.value)}>
                    ${p.choices.map(c => html`<option value=${c}>${c}</option>`)}
                  </select>`
                : p.type === "bool" ? html`
                  <label class="check"><input type="checkbox" checked=${!!v}
                    onChange=${ev => set(ev.target.checked)} /> on</label>`
                : html`
                  <input class="input" type=${p.type === "str" ? "text" : "number"}
                         placeholder="default" value=${v}
                         onInput=${ev => set(ev.target.value === "" ? null
                           : (p.type === "str" ? ev.target.value : Number(ev.target.value)))} />`}
              </div>`;
            })}
          </div>
        </div>`}

        <div class="card elev-sm" style="padding:18px 20px; gap:12px">
          <div style="display:flex; align-items:baseline">
            <div class="kicker" style="flex:1">Text</div>
            <div style="font-size:12px; color:var(--color-neutral-600); font-variant-numeric:tabular-nums">${charInfo}</div>
          </div>
          <textarea class="input" style="min-height:140px; font-size:15px; line-height:1.7"
                    placeholder="Paste or type the text to speak…"
                    value=${text} onInput=${ev => setText(ev.target.value)}></textarea>
          <div style="display:flex; flex-wrap:wrap; gap:12px; align-items:center">
            <label class="seg">
              <span class="seg-opt"><input type="checkbox" checked=${fmt === "wav"}
                onChange=${() => setFmt("wav")} />WAV</span>
              <span class="seg-opt"><input type="checkbox" checked=${fmt === "mp3"}
                onChange=${() => setFmt("mp3")} />MP3</span>
            </label>
            <div style="flex:1"></div>
            <button class="btn btn-primary" style="min-height:46px; padding-inline:26px; font-size:14px"
                    disabled=${generating} onClick=${generate}>
              <${IcStudio} size=${15} />
              ${compare && targets.length > 1 ? `Generate ×${targets.length}` : "Generate"}
            </button>
          </div>
          ${blockReason && text.length > 0 && html`
            <div style="font-size:12.5px; color:var(--color-accent-700)">${blockReason}</div>`}
        </div>
      </div>

      <div style="display:flex; flex-direction:column; gap:16px; min-width:0">
        ${resultIds.length > 0 && html`<div class="kicker">Results</div>`}
        ${resultIds.map(id => html`<${ResultCard} jobId=${id} key=${id} />`)}
        ${resultIds.length === 0 && html`
          <div class="dashed-empty">
            Results land here — playable, downloadable,<br />and saved to History automatically.
          </div>`}
      </div>
    </div>
  </div>`;
}
