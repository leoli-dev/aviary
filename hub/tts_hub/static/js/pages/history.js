import { html, useState, useEffect, useRef } from "../h.js";
import { api } from "../api.js";
import { authUrl } from "../auth.js";
import { withDownload } from "../urls.js";
import { appendPage, mergeNewest, remaining } from "../history-data.js";
import { t } from "../i18n.js";
import { engines, jobs, toast, confirmDialog, dialog, studioPreset, fmtDur, go } from "../store.js";
import * as player from "../player.js";
import { IcDownload, IcLoad, IcTrash, IcPlay, IcPause } from "../icons.js";

const PAGE = 100;

export function History() {
  const [rows, setRows] = useState(null);
  const [total, setTotal] = useState(0);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState("all");

  const paging = useRef(false);         // a Load more request is in flight
  const refreshQueued = useRef(false);  // a job finished while it was

  const fetchPage = (offset) =>
    api.get(`/api/history?limit=${PAGE}&offset=${offset}`);

  const load = async () => {
    // Merging a fresh first page mid-flight would insert rows above the
    // offset the in-flight page was asked for, so that page comes back
    // shifted and half of it is dropped as already-seen. Wait our turn.
    if (paging.current) { refreshQueued.current = true; return; }
    try {
      const page = await fetchPage(0);
      setRows(cur => (cur === null ? page.items : mergeNewest(cur, page.items)));
      setTotal(page.total);
    } catch (err) { toast(err.message); }
  };

  const loadMore = async () => {
    paging.current = true;
    setBusy(true);
    try {
      const page = await fetchPage(rows.length);
      setRows(cur => appendPage(cur, page.items));
      setTotal(page.total);
    } catch (err) { toast(err.message); }
    finally {
      paging.current = false;
      setBusy(false);
      if (refreshQueued.current) { refreshQueued.current = false; load(); }
    }
  };

  useEffect(() => { load(); }, []);
  useEffect(() => {
    const done = Object.values(jobs.value).filter(j => j.status === "done").length;
    if (rows !== null && done) load();
  }, [Object.values(jobs.value).filter(j => j.status === "done").length]);

  const del = (r) => confirmDialog(
    t("history.deleteTitle"),
    t("history.deleteBody"),
    t("common.delete"),
    async () => {
      try {
        await api.del(`/api/history/${r.id}`);
        setRows(cur => cur.filter(row => row.id !== r.id));
        setTotal(n => Math.max(0, n - 1));
      } catch (err) { toast(err.message); }
      dialog.value = null;
    });

  const reuse = async (r) => {
    const full = await api.get(`/api/history/${r.id}`);
    studioPreset.value = {
      engine: full.engine, text: full.text,
      params: JSON.parse(full.params || "{}"),
      voice_id: full.voice_id || null,
    };
    go("studio");
  };

  if (rows === null) return html`<div class="page-head"><div class="lead"><h2>${t("history.title")}</h2></div></div>`;
  const left = remaining(total, rows.length);
  const engineIds = [...new Set(rows.map(r => r.engine))];
  const shown = filter === "all" ? rows : rows.filter(r => r.engine === filter);
  const titleOf = id => engines.value.find(e => e.id === id)?.title || id;

  return html`<div>
    <div class="page-head">
      <div class="lead">
        <h2>${t("history.title")}</h2>
        <p class="text-muted">${t("history.tagline")}</p>
      </div>
      <select class="input" style="height:40px; width:auto; min-width:160px"
              value=${filter} onChange=${ev => setFilter(ev.target.value)}>
        <option value="all">${t("history.allEngines")}</option>
        ${engineIds.map(id => html`<option value=${id}>${titleOf(id)}</option>`)}
      </select>
    </div>

    <div style="display:flex; flex-direction:column; gap:10px">
      ${shown.map(r => {
        const key = "hist:" + r.id;
        const isPlaying = player.playing.value === key;
        const frac = isPlaying && player.dur.value ? player.pos.value / player.dur.value : 0;
        const t2 = (r.created_at || "").replace("T", " ").slice(5, 16);
        return html`<div class="card elev-sm" style="padding:13px 18px; gap:8px" key=${r.id}>
          <div style="display:flex; align-items:center; gap:12px; flex-wrap:wrap">
            <button class="play-btn line" title=${t("common.playPause")}
                    onClick=${() => player.toggle(key, authUrl(`/api/history/${r.id}/audio`))}>
              ${isPlaying ? html`<${IcPause} size=${15} />` : html`<${IcPlay} size=${15} />`}
            </button>
            <div style="flex:1; min-width:180px">
              <div style="font-size:13.5px; font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:52ch">
                "${r.text_preview}"</div>
              <div style="display:flex; gap:8px; align-items:center; font-size:11.5px; color:var(--color-neutral-600); margin-top:3px; flex-wrap:wrap">
                <span>${t2}</span><span>·</span>
                <span style="color:var(--color-accent-700); font-weight:600">${titleOf(r.engine)}</span><span>·</span>
                <span style="font-variant-numeric:tabular-nums; white-space:nowrap">${fmtDur(r.duration)} · RTF ${r.rtf ?? "—"}</span>
                ${r.voice_mode === "clone" && html`<span class="tag tag-accent" style="font-size:10px">${t("common.cloneTag")}</span>`}
              </div>
            </div>
            <div style="display:flex; gap:7px">
              <a class="btn btn-secondary btn-icon" title=${t("history.download")}
                 href="${withDownload(authUrl(`/api/history/${r.id}/audio`))}"
                 download="${r.engine}-${r.id}.${r.format}">
                <${IcDownload} size=${14} />
              </a>
              <button class="btn btn-secondary btn-icon" title=${t("history.loadIntoStudio")} onClick=${() => reuse(r)}>
                <${IcLoad} size=${14} />
              </button>
              <button class="btn btn-secondary btn-icon" title=${t("common.delete")} onClick=${() => del(r)}>
                <${IcTrash} size=${14} />
              </button>
            </div>
          </div>
          ${isPlaying && html`
            <div class="seek-track" style="height:6px" onClick=${ev => {
              const rect = ev.currentTarget.getBoundingClientRect();
              player.seekTo((ev.clientX - rect.left) / rect.width);
            }}>
              <div class="seek-fill" style="transform:scaleX(${frac})"></div>
            </div>`}
        </div>`;
      })}
    </div>

    ${left > 0 && html`
      <div style="display:flex; justify-content:center; margin-top:14px">
        <button class="btn btn-secondary" style="min-height:40px"
                disabled=${busy} onClick=${loadMore}>
          ${busy ? t("history.loadingMore") : t("history.loadMore", { n: left })}
        </button>
      </div>`}

    ${!shown.length && html`
      <div class="dashed-empty">${t("history.empty")}</div>`}
  </div>`;
}
