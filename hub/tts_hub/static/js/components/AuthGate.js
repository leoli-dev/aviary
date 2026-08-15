// Login prompt for a hub started with an access token. Only ever rendered
// when the API answered 401 — a hub without a token never shows it.
import { html, useState } from "../h.js";
import { t } from "../i18n.js";
import { submitToken } from "../auth.js";
import { authPrompt } from "../store.js";

function TokenDialog() {
  const [value, setValue] = useState("");
  const submit = (ev) => {
    ev?.preventDefault();
    if (value.trim()) submitToken(value);
  };

  return html`<div class="dialog-backdrop">
    <form class="dialog elev-lg" role="dialog" aria-modal="true" onSubmit=${submit}>
      <div class="dialog-title">${t("auth.title")}</div>
      <div class="dialog-body" style="display:flex; flex-direction:column; gap:12px">
        <p style="margin:0; font-size:13.5px; line-height:1.6">${t("auth.body")}</p>
        <input class="input mono" type="password" autofocus autocomplete="current-password"
               placeholder=${t("auth.placeholder")} value=${value}
               onInput=${ev => setValue(ev.target.value)} />
      </div>
      <div class="dialog-actions">
        <button class="btn btn-primary" style="min-height:42px" type="submit"
                disabled=${!value.trim()}>${t("auth.cta")}</button>
      </div>
    </form>
  </div>`;
}

export function AuthGate() {
  return authPrompt.value ? html`<${TokenDialog} />` : null;
}
