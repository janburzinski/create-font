import { Show, createEffect, createMemo, createSignal, on, onCleanup } from "solid-js";
import type { FontDoc } from "../../types/font";
import { Modal } from "../ui/Modal";
import { Icon } from "../ui/Icon";
import { toast } from "../../lib/app/toasts";
import { play } from "../../lib/sound/sound";
import { fontNames } from "../../lib/font/font-info";
import { fontFaceCss, unicodeRange } from "../../lib/export/webfont";
import { buildWebFont, download } from "../../lib/export/webfont-export";
import { track } from "../../lib/app/analytics";
import type { BuiltFont } from "../../types/export";

export const kb = (bytes: number) => (bytes < 10240 ? (bytes / 1024).toFixed(1) : Math.round(bytes / 1024).toString()) + " KB";

async function copyText(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast(`Copied ${what}`);
  } catch {
    toast("Couldn't copy. Select the text instead.", "error");
  }
}

/** The font as WOFF2 with the @font-face rule that loads it. */
export function WebFontDialog(props: { doc: FontDoc; open: boolean; onClose: () => void }) {
  const names = createMemo(() => fontNames(props.doc));
  // the rule only needs the names and the characters, so it shows at once
  const css = createMemo(() => fontFaceCss([{ names: names(), base: names().postScript, unicodeRange: unicodeRange(props.doc) }], ["woff2"]));
  const [font, setFont] = createSignal<BuiltFont | null>(null);
  const [failed, setFailed] = createSignal(false);
  // every change to the font starts a new build (after a short pause); only the latest one is kept
  let latest = 0, timer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => { latest = -1; clearTimeout(timer); });
  createEffect(on(() => props.doc, (doc, previous) => {
    const build = ++latest;
    setFont(null);
    setFailed(false);
    clearTimeout(timer);
    timer = setTimeout(() => {
      buildWebFont(doc).then(
        (built) => build === latest && setFont(built),
        () => build === latest && setFailed(true),
      );
    }, previous ? 300 : 0);
  }));
  const save = () => {
    const f = font();
    if (!f?.woff2) return;
    download(f.woff2, `${f.base}.woff2`, "font/woff2");
    track("webfont_exported", { kb: Math.round(f.woff2.length / 1024), otf_kb: Math.round((f.otf?.length ?? 0) / 1024) });
    play("success");
  };
  return (
    <Modal open={props.open} onClose={props.onClose} labelledby="webfont-title">
      <div class="modal-head">
        <h2 id="webfont-title">Web font</h2>
        <p>Your font as WOFF2, the compressed format every browser reads. Put the file next to your stylesheet and add this rule.</p>
      </div>
      <div class="modal-body webfont-body">
        <div class="webfont-file" aria-live="polite">
          <span class="mono">{names().postScript}.woff2</span>
          <span class="help">
            <Show when={font()} fallback={failed() ? "Couldn't build the web font." : "Compressing…"}>
              {(f) => <>{kb(f().woff2!.length)} · {Math.round(100 - (f().woff2!.length / f().otf!.length) * 100)}% smaller than the .otf ({kb(f().otf!.length)})</>}
            </Show>
          </span>
        </div>
        <div class="agents-code webfont-css">
          <pre class="mono" tabIndex={0} aria-label="@font-face rule">{css()}</pre>
          <button class="btn btn-sm" onClick={() => copyText(css(), "the CSS")} aria-label="Copy the CSS"><Icon name="copy" /> Copy</button>
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn" onClick={props.onClose}>Close</button>
        <button class="btn btn-primary" data-silent disabled={!font()} onClick={save}><Icon name="download" /> Download .woff2</button>
      </div>
    </Modal>
  );
}