import { For, Show, createMemo, createUniqueId, type JSX } from "solid-js";
import type { FontDoc, FontInfo } from "../../types/font";
import { Modal } from "../ui/Modal";
import { setInfo } from "../../lib/data/store";
import { autoItalic, autoWeight, fontNames } from "../../lib/font/font-info";
import { WEIGHT_NAMES, LICENSES } from "../../constants/font-info";

const WEIGHTS = Object.entries(WEIGHT_NAMES).map(([w, name]) => ({ value: Number(w), name }));

/** One text field that saves when it loses focus (one undo step per change, not per key). */
function Field(props: { label: string; field: keyof FontInfo; doc: FontDoc; placeholder?: string; hint?: string; type?: string; mono?: boolean; maxLength?: number }) {
  const value = () => (props.doc.info?.[props.field] as string | undefined) ?? "";
  const id = createUniqueId();
  return (
    <div class="info-field">
      <label class="label" for={id}>{props.label}</label>
      <input
        id={id}
        aria-describedby={props.hint ? id + "-hint" : undefined}
        class="input"
        classList={{ mono: props.mono }}
        type={props.type ?? "text"}
        value={value()}
        placeholder={props.placeholder}
        maxLength={props.maxLength ?? 200}
        spellcheck={false}
        onChange={(e) => setInfo({ [props.field]: e.currentTarget.value.trim() || undefined })}
      />
      <Show when={props.hint}><span class="help" id={id + "-hint"}>{props.hint}</span></Show>
    </div>
  );
}

function Select(props: { label: string; value: string; onChange: (value: string) => void; children: JSX.Element; hint?: string }) {
  const id = createUniqueId();
  return (
    <div class="info-field">
      <label class="label" for={id}>{props.label}</label>
      <select id={id} class="input" aria-describedby={props.hint ? id + "-hint" : undefined} value={props.value} onChange={(e) => props.onChange(e.currentTarget.value)}>{props.children}</select>
      <Show when={props.hint}><span class="help" id={id + "-hint"}>{props.hint}</span></Show>
    </div>
  );
}

/** Names, style, credits and license: what the exported font says about itself. */
export function FontInfoDialog(props: { doc: FontDoc; open: boolean; onClose: () => void }) {
  const names = createMemo(() => fontNames(props.doc));
  const info = () => props.doc.info ?? {};
  const licenseKind = () => {
    const text = info().license;
    if (!text) return "none";
    return (Object.keys(LICENSES) as (keyof typeof LICENSES)[]).find((k) => LICENSES[k].text === text) ?? "custom";
  };
  const setLicense = (kind: string) => {
    if (kind === "none") setInfo({ license: undefined, licenseUrl: undefined });
    else if (kind === "custom") setInfo({ license: info().license && licenseKind() !== "custom" ? "" : info().license || "All rights reserved.", licenseUrl: undefined });
    else { const l = LICENSES[kind as keyof typeof LICENSES]; setInfo({ license: l.text, licenseUrl: l.url }); }
  };
  const year = new Date().getFullYear();
  return (
    <Modal open={props.open} onClose={props.onClose} labelledby="info-title">
      <div class="modal-head">
        <h2 id="info-title">Font info</h2>
        <p>What the exported font says about itself: how it's listed in font menus, who made it, and how it may be used.</p>
      </div>
      <div class="modal-body info-body">
        <fieldset class="info-group">
          <legend>Name and style</legend>
          <div class="info-grid">
            <Field label="Family" field="family" doc={props.doc} placeholder={props.doc.name} maxLength={63} />
            <Select label="Weight" value={String(info().weight ?? "auto")} onChange={(v) => setInfo({ weight: v === "auto" ? undefined : Number(v) })}>
              <option value="auto">Automatic · {WEIGHT_NAMES[autoWeight(props.doc)]} ({autoWeight(props.doc)})</option>
              <For each={WEIGHTS}>{(w) => <option value={w.value}>{w.name} ({w.value})</option>}</For>
            </Select>
            <Select label="Italic" value={info().italic === undefined ? "auto" : info().italic ? "yes" : "no"} onChange={(v) => setInfo({ italic: v === "auto" ? undefined : v === "yes" })}>
              <option value="auto">Automatic · {autoItalic(props.doc) ? "italic" : "upright"}</option>
              <option value="no">Upright</option>
              <option value="yes">Italic</option>
            </Select>
            <Field label="Style name" field="style" doc={props.doc} placeholder={names().style} maxLength={63} hint="Leave empty to name it after the weight." />
            <Field label="Version" field="version" doc={props.doc} placeholder="1.000" mono maxLength={7} />
          </div>
        </fieldset>
        <fieldset class="info-group">
          <legend>Credits and license</legend>
          <div class="info-grid">
            <Field label="Designer" field="designer" doc={props.doc} />
            <Field label="Designer website" field="designerUrl" doc={props.doc} type="url" placeholder="https://" />
            <Field label="Copyright" field="copyright" doc={props.doc} placeholder={`Copyright ${year} ${info().designer || "Your Name"}`} />
            <Select label="License" value={licenseKind()} onChange={setLicense} hint={licenseKind() === "ofl" ? "Free to use, share and modify; the most common license for open fonts." : undefined}>
              <option value="none">None</option>
              <option value="ofl">{LICENSES.ofl.label}</option>
              <option value="cc0">{LICENSES.cc0.label}</option>
              <option value="custom">Your own text</option>
            </Select>
          </div>
          <Show when={licenseKind() === "custom"}>
            <label class="info-field">
              <span class="label">License text</span>
              <textarea class="input info-license" aria-label="License text" value={info().license ?? ""} maxLength={4000} onChange={(e) => setInfo({ license: e.currentTarget.value.trim() || undefined })} />
            </label>
            <Field label="License URL" field="licenseUrl" doc={props.doc} type="url" placeholder="https://" />
          </Show>
          <Select label="Embedding in documents" value={info().embedding ?? "installable"} onChange={(v) => setInfo({ embedding: v === "installable" ? undefined : (v as FontInfo["embedding"]) })}>
            <option value="installable">Allowed, and installable</option>
            <option value="editable">Allowed for editing documents</option>
            <option value="preview">Allowed for viewing and printing only</option>
            <option value="restricted">Not allowed</option>
          </Select>
        </fieldset>
        <details class="info-more">
          <summary>More</summary>
          <div class="info-grid">
            <Field label="Manufacturer" field="manufacturer" doc={props.doc} />
            <Field label="Manufacturer website" field="vendorUrl" doc={props.doc} type="url" placeholder="https://" />
            <Field label="Vendor ID" field="vendorId" doc={props.doc} mono maxLength={4} hint="Four letters, if you registered one with Microsoft." />
            <Field label="Trademark" field="trademark" doc={props.doc} />
          </div>
          <Field label="Description" field="description" doc={props.doc} placeholder="Made with create" />
        </details>
      </div>
      <div class="modal-foot info-foot">
        <span class="help info-summary">Listed as <b>{names().family}</b> › <b>{names().style}</b> · <span class="mono">{names().postScript}.otf</span></span>
        <button class="btn" onClick={props.onClose}>Done</button>
      </div>
    </Modal>
  );
}
