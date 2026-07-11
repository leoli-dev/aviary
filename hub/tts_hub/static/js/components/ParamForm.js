import { html } from "../h.js";

// capabilities["params"] -> controls. Values live in the parent's state
// object keyed by param name; unset values fall back to schema defaults.
export function ParamForm({ schema, values, onChange }) {
  if (!schema?.length) return null;
  const set = (name, v) => onChange({ ...values, [name]: v });

  return html`${schema.map(spec => {
    const name = spec.name;
    const label = spec.label || name;
    const v = values[name] ?? spec.default ?? "";
    if (spec.type === "bool") {
      return html`<div class="field" key=${name}>
        <label>
          <input type="checkbox" checked=${!!v}
                 onChange=${e => set(name, e.target.checked)} />
          ${" "}${label}
        </label>
      </div>`;
    }
    if (spec.type === "enum" && spec.choices?.length) {
      return html`<div class="field" key=${name}>
        <label>${label}</label>
        <select value=${v} onChange=${e => set(name, e.target.value)}>
          ${spec.choices.map(c => html`<option value=${c}>${c}</option>`)}
        </select>
      </div>`;
    }
    if ((spec.type === "float" || spec.type === "int")
        && spec.min != null && spec.max != null) {
      const step = spec.step ?? (spec.type === "int" ? 1 : 0.1);
      return html`<div class="field" key=${name}>
        <label>${label}</label>
        <div class="range-row">
          <input type="range" min=${spec.min} max=${spec.max} step=${step}
                 value=${v === "" ? spec.default : v}
                 onInput=${e => set(name, Number(e.target.value))} />
          <span class="val">${v === "" ? spec.default : v}</span>
        </div>
      </div>`;
    }
    if (spec.type === "float" || spec.type === "int") {
      return html`<div class="field" key=${name}>
        <label>${label}</label>
        <input type="number" value=${v}
               placeholder=${spec.default ?? "默认"}
               onInput=${e => set(name, e.target.value === "" ? null : Number(e.target.value))} />
      </div>`;
    }
    return html`<div class="field" key=${name}>
      <label>${label}</label>
      <input type="text" value=${v} placeholder=${spec.default ?? ""}
             onInput=${e => set(name, e.target.value)} />
    </div>`;
  })}`;
}
