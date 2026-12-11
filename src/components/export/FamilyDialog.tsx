import { For, Show, createMemo, createSignal, createUniqueId, onCleanup } from "solid-js";
import type { FontDoc } from "../../types/font";
import { Modal } from "../ui/Modal";
import { Icon } from "../ui/Icon";
import { play } from "../../lib/sound/sound";
import { toast } from "../../lib/app/toasts";
import { fontNames } from "../../lib/font/font-info";
import { familyMembers, italicSlantOf, memberFamily, penPlans, styleSuffix } from "../../lib/export/webfont";
import { downloadFamily } from "../../lib/export/webfont-export";
import { kb } from "./WebFontDialog";
import type { FontFormat, FamilyProgress } from "../../types/export";
import { WEIGHT_NAMES } from "../../constants/font-info";
import { FAMILY_WEIGHTS } from "../../constants/export";

const FORMATS: { key: FontFormat | "css"; label: string; hint: string }[] = [
  { key: "otf", label: "OpenType (.otf)", hint: "to install, for apps" },
  { key: "woff2", label: "WOFF2", hint: "for websites" },
  { key: "css", label: "CSS", hint: "one @font-face rule per style" },
];

const listed = (styles: string[]) => (styles.length < 2 ? styles.join("") : `${styles.slice(0, -1).join(", ")} and ${styles.at(-1)}`);

/** Several weights and italics of the font from the same drawings, in one zip. */
export function FamilyDialog(props: { doc: FontDoc; open: boolean; onClose: () => void }) {
  const id = createUniqueId();
  const base = createMemo(() => fontNames(props.doc));
  const plans = createMemo(() => penPlans(props.doc));
  const family = createMemo(() => memberFamily(props.doc));
  const heaviest = createMemo(() => Math.max(...FAMILY_WEIGHTS.filter((w) => plans()[w].available)));
  const [weights, setWeights] = createSignal(new Set([400, 700].filter((w) => penPlans(props.doc)[w].available)));
  const [italic, setItalic] = createSignal(false);
  const [slant, setSlant] = createSignal(italicSlantOf(props.doc));
  const [formats, setFormats] = createSignal(new Set<FontFormat | "css">(["otf", "woff2", "css"]));
  const [progress, setProgress] = createSignal<FamilyProgress | null>(null);
  const [result, setResult] = createSignal<string | null>(null);
  let controller: AbortController | undefined;
  onCleanup(() => controller?.abort());

  const fontFormats = () => (["otf", "woff2"] as const).filter((f) => formats().has(f));
  const options = () => ({ weights: [...weights()].filter((w) => plans()[w].available), italic: italic(), slant: slant(), formats: [...fontFormats()], css: formats().has("css") });
  const styles = createMemo(() => familyMembers(props.doc, options()).map((d) => fontNames(d).style));
  const files = () => styles().length * fontFormats().length + (formats().has("css") ? 1 : 0);
  const busy = () => !!progress();
  const problem = () => (!options().weights.length ? "Choose at least one weight." : !fontFormats().length ? "Choose .otf or WOFF2 as well." : null);
  const toggle = <T,>(set: Set<T>, value: T, on: boolean) => { const next = new Set(set); if (on) next.add(value); else next.delete(value); return next; };

  const run = async () => {
    if (problem() || busy()) return;
    controller = new AbortController();
    setResult(null);
    setProgress({ done: 0, total: styles().length, style: styles()[0] });
    try {
      const out = await downloadFamily(props.doc, options(), (p) => setProgress(p), controller.signal);
      setResult(`Saved ${out.name} · ${kb(out.data.length)}`);
      play("success");
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) toast("Couldn't export the family. Try again.", "error");
    } finally {
      setProgress(null);
      controller = undefined;
    }
  };

  return (
    <Modal open={props.open} onClose={props.onClose} labelledby={`${id}-title`}>
      <div class="modal-head">
        <h2 id={`${id}-title`}>Export family</h2>
        <p>More weights and italics drawn with the same pen, named so font menus group them as one family.</p>
      </div>
      <div class="modal-body family-body">
        <fieldset class="info-group" disabled={busy()}>
          <legend>Weights</legend>
          <div class="family-weights">
            <For each={FAMILY_WEIGHTS}>
              {(w) => (
                <label class="check">
                  <input
                    type="checkbox"
                    checked={plans()[w].available && weights().has(w)}
                    disabled={!plans()[w].available}
                    aria-describedby={plans()[w].available ? undefined : `${id}-heaviest`}
                    onChange={(e) => setWeights(toggle(weights(), w, e.currentTarget.checked))}
                  />
                  <span>{WEIGHT_NAMES[w]} <span class="faint mono">{w}</span></span>
                </label>
              )}
            </For>
          </div>
          <span class="help" id={`${id}-base`}>
            This font is {WEIGHT_NAMES[base().weight]} ({base().weight}). Other weights change the pen: stems grow and shrink, bars stay thin enough to keep e, a and s open.
          </span>
          <Show when={heaviest() < 900}>
            <span class="help" id={`${id}-heaviest`}>
              {heaviest() === base().weight
                ? "Its horizontal strokes already fill the x-height, so nothing heavier fits without closing the counters."
                : `Heavier than ${WEIGHT_NAMES[heaviest()]}, the counters would close.`}
            </span>
          </Show>
        </fieldset>
        <fieldset class="info-group" disabled={busy()}>
          <legend>Italics</legend>
          <div class="family-italic">
            <label class="check">
              <input type="checkbox" checked={italic()} onChange={(e) => setItalic(e.currentTarget.checked)} />
              <span>Add an italic of every weight</span>
            </label>
            <div class="family-slant">
              <label class="label" for={`${id}-slant`}>Slant</label>
              <input
                id={`${id}-slant`}
                class="input num-input"
                type="number"
                min={1}
                max={30}
                step={0.5}
                value={slant()}
                disabled={!italic()}
                aria-describedby={`${id}-slant-hint`}
                onChange={(e) => {
                  const v = Number(e.currentTarget.value);
                  const next = Number.isFinite(v) ? Math.max(1, Math.min(30, v)) : italicSlantOf(props.doc);
                  setSlant(next);
                  e.currentTarget.value = String(next);
                }}
              />
              <span class="faint" aria-hidden="true">°</span>
            </div>
          </div>
          <span class="help" id={`${id}-slant-hint`}>{base().italic ? "Your letters already lean; the upright styles stand straight." : "Italics are your letters slanted, 1–30 degrees."}</span>
        </fieldset>
        <fieldset class="info-group" disabled={busy()}>
          <legend>Files</legend>
          <div class="family-formats">
            <For each={FORMATS}>
              {(f) => (
                <label class="check">
                  <input type="checkbox" checked={formats().has(f.key)} onChange={(e) => setFormats(toggle(formats(), f.key, e.currentTarget.checked))} />
                  <span>{f.label} <span class="faint">{f.hint}</span></span>
                </label>
              )}
            </For>
          </div>
        </fieldset>
        <p class="help family-summary">
          <Show when={styles().length} fallback="No styles chosen yet.">
            <b>{family()}</b> in {listed(styles())}.
            <Show when={styleSuffix(props.doc)}>{(suffix) => <> “{suffix()}” from the style name joins the family name, the way Roboto Condensed works.</>}</Show>
          </Show>
        </p>
      </div>
      <div class="modal-foot info-foot">
        <div class="family-status" aria-live="polite">
          <Show when={progress()} fallback={<span class="help">{problem() ?? result() ?? `${styles().length} ${styles().length === 1 ? "style" : "styles"} · ${files()} ${files() === 1 ? "file" : "files"} in a .zip`}</span>}>
            {(p) => (
              <>
                <div class="progress" role="progressbar" aria-label="Exporting the family" aria-valuemin={0} aria-valuemax={p().total} aria-valuenow={p().done}><i style={{ width: `${(p().done / p().total) * 100}%` }} /></div>
                <span class="help">{p().done < p().total ? `Building ${p().total - p().done === 1 ? "the last style" : "styles"} · ${p().done} of ${p().total} done` : "Packing the zip…"}</span>
              </>
            )}
          </Show>
        </div>
        <div class="family-actions">
          <button class="btn" onClick={props.onClose}>{busy() ? "Cancel" : "Close"}</button>
          <button class="btn btn-primary" data-silent disabled={!!problem() || busy()} onClick={run}><Icon name="download" /> Export {styles().length || ""} {styles().length === 1 ? "style" : "styles"}</button>
        </div>
      </div>
    </Modal>
  );
}