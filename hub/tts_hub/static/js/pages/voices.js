import { html, useEffect } from "../h.js";
import { api } from "../api.js";
import { voices, refreshVoices, toast, dialog, confirmDialog, go, studioPreset } from "../store.js";
import * as player from "../player.js";
import { IcUpload, IcTrash, IcWarn, IcPlay, IcPause } from "../icons.js";

export function Voices() {
  useEffect(() => { refreshVoices(); }, []);
  const list = voices.value;

  const del = (v) => confirmDialog(
    `Delete "${v.name}"?`,
    "The reference audio file is removed. Engines that cloned from it keep their finished generations.",
    "Delete",
    async () => {
      try { await api.del(`/api/voices/${v.id}`); await refreshVoices(); }
      catch (err) { toast(err.message); }
      dialog.value = null;
      toast(`Deleted ${v.name}`);
    });

  const useIt = (v) => {
    studioPreset.value = { engine: null, voice_id: v.id };
    go("studio");
  };

  return html`<div>
    <div class="page-head">
      <div class="lead">
        <h2>Reference voices</h2>
        <p class="text-muted">Upload once, clone with any engine that supports it. 3–30 s of clean speech works best.</p>
      </div>
      <button class="btn btn-primary" style="min-height:44px"
              onClick=${() => { dialog.value = { type: "upload" }; }}>
        <${IcUpload} size=${15} /> Upload voice
      </button>
    </div>

    <div style="display:flex; flex-direction:column; gap:12px">
      ${list.map(v => {
        const key = "voice:" + v.id;
        const isPlaying = player.playing.value === key;
        const warns = v.warnings ? JSON.parse(v.warnings) : [];
        return html`<div class="card elev-sm" style="padding:15px 18px; gap:10px" key=${v.id}>
          <div style="display:flex; align-items:center; gap:12px; flex-wrap:wrap">
            <button class="play-btn alt" title="Play / pause"
                    onClick=${() => player.toggle(key, `/api/voices/${v.id}/audio`)}>
              ${isPlaying ? html`<${IcPause} size=${15} />` : html`<${IcPlay} size=${15} />`}
            </button>
            <div style="flex:1; min-width:150px">
              <div style="font-family:var(--font-heading); font-size:16px">${v.name}</div>
              <div style="font-size:12px; color:var(--color-neutral-600); font-variant-numeric:tabular-nums">
                ${v.duration}s · ${(v.sample_rate / 1000).toFixed(1)} kHz
              </div>
            </div>
            ${v.transcript
              ? html`<span class="tag tag-accent-2">transcript ✓</span>`
              : html`<span class="tag tag-neutral">no transcript</span>`}
            <button class="btn btn-secondary" style="min-height:40px; font-size:12.5px"
                    onClick=${() => useIt(v)}>Clone with it</button>
            <button class="btn btn-secondary btn-icon" title="Delete" onClick=${() => del(v)}>
              <${IcTrash} size=${15} />
            </button>
          </div>
          ${warns.map(w => html`
            <div class="notice notice-warn" style="font-size:12.5px; padding:9px 14px">
              <${IcWarn} size=${14} /> ${w}
            </div>`)}
        </div>`;
      })}
    </div>

    ${!list.length && html`
      <div class="dashed-empty">
        No reference voices yet. Upload 3–30 seconds of clean single-speaker audio
        and clone that voice with any supporting engine.
      </div>`}

    <div class="foot-note">
      A matching transcript noticeably improves clone similarity — and some engines
      (Qwen3-TTS, F5-TTS) require it. On iPhone: record in Voice Memos, then upload the file here.
    </div>
  </div>`;
}
