import { html, useEffect } from "../h.js";
import { api } from "../api.js";
import { authUrl } from "../auth.js";
import { t, tBackend } from "../i18n.js";
import { voices, refreshVoices, toast, dialog, confirmDialog, go, studioPreset } from "../store.js";
import * as player from "../player.js";
import { IcUpload, IcTrash, IcWarn, IcPlay, IcPause } from "../icons.js";
import { deleteVoice } from "../voice-actions.js";

export function Voices() {
  useEffect(() => { refreshVoices(); }, []);
  const list = voices.value;

  const del = (v) => confirmDialog(
    t("voices.deleteTitle", { name: v.name }),
    t("voices.deleteBody"),
    t("common.delete"),
    () => deleteVoice({
      api, refreshVoices,
      closeDialog: () => { dialog.value = null; },
      toast: result => result.kind === "success"
        ? toast(t("voices.deletedToast", { name: v.name }))
        : toast(result.error.message),
      voice: v,
    }));

  const useIt = (v) => {
    studioPreset.value = { engine: null, voice_id: v.id };
    go("studio");
  };

  return html`<div>
    <div class="page-head">
      <div class="lead">
        <h2>${t("voices.title")}</h2>
        <p class="text-muted">${t("voices.tagline")}</p>
      </div>
      <button class="btn btn-primary" style="min-height:44px"
              onClick=${() => { dialog.value = { type: "upload" }; }}>
        <${IcUpload} size=${15} /> ${t("voices.upload")}
      </button>
    </div>

    <div style="display:flex; flex-direction:column; gap:12px">
      ${list.map(v => {
        const key = "voice:" + v.id;
        const isPlaying = player.playing.value === key;
        const warns = v.warnings ? JSON.parse(v.warnings) : [];
        return html`<div class="card elev-sm" style="padding:15px 18px; gap:10px" key=${v.id}>
          <div style="display:flex; align-items:center; gap:12px; flex-wrap:wrap">
            <button class="play-btn alt" title=${t("common.playPause")}
                    onClick=${() => player.toggle(key, authUrl(`/api/voices/${v.id}/audio`))}>
              ${isPlaying ? html`<${IcPause} size=${15} />` : html`<${IcPlay} size=${15} />`}
            </button>
            <div style="flex:1; min-width:150px">
              <div style="font-family:var(--font-heading); font-size:16px">${v.name}</div>
              <div style="font-size:12px; color:var(--color-neutral-600); font-variant-numeric:tabular-nums">
                ${v.duration}s · ${(v.sample_rate / 1000).toFixed(1)} kHz
              </div>
            </div>
            ${v.transcript
              ? html`<span class="tag tag-accent-2">${t("common.transcriptOk")}</span>`
              : html`<span class="tag tag-neutral">${t("common.noTranscript")}</span>`}
            <button class="btn btn-secondary" style="min-height:40px; font-size:12.5px"
                    onClick=${() => useIt(v)}>${t("voices.cloneWithIt")}</button>
            <button class="btn btn-secondary btn-icon" title=${t("common.delete")} onClick=${() => del(v)}>
              <${IcTrash} size=${15} />
            </button>
          </div>
          ${warns.map(w => html`
            <div class="notice notice-warn" style="font-size:12.5px; padding:9px 14px">
              <${IcWarn} size=${14} /> ${tBackend(w)}
            </div>`)}
        </div>`;
      })}
    </div>

    ${!list.length && html`
      <div class="dashed-empty">
        ${t("voices.empty")}
      </div>`}

    <div class="foot-note">
      ${t("voices.footNote")}
    </div>
  </div>`;
}
