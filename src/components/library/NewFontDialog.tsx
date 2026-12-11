import { createSignal } from "solid-js";
import { Modal } from "../ui/Modal";
import { Icon } from "../ui/Icon";

export function NewFontDialog(props: { open: boolean; onClose: () => void; onCreate: (name: string, start: "template" | "blank") => Promise<void> }) {
  const [name, setName] = createSignal("");
  const [start, setStart] = createSignal<"template" | "blank">("template");
  const [busy, setBusy] = createSignal(false);
  const submit = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    try {
      await props.onCreate(name().trim() || (start() === "blank" ? "My Handwriting" : "Untitled Sans"), start());
      setName("");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open={props.open} onClose={props.onClose} labelledby="new-title">
      <form onSubmit={submit}>
        <div class="modal-head">
          <h2 id="new-title">New font</h2>
          <p>Start from a skeleton you can reshape, or from a blank page you fill with your own handwriting.</p>
        </div>
        <div class="modal-body">
          <input class="input" placeholder={start() === "blank" ? "My Handwriting" : "Untitled Sans"} value={name()} onInput={(e) => setName(e.currentTarget.value)} aria-label="Font name" maxLength={60} autofocus />
          <div class="choice-grid">
            <button type="button" class="choice" aria-pressed={start() === "template"} onClick={() => setStart("template")}>
              <svg class="glyph-demo" viewBox="0 0 120 44" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round"><path d="M8 38 22 6l14 32M13 26h18" /><ellipse cx="57" cy="27" rx="11" ry="11" /><path d="M68 16v22M84 6v32M84 26c0-14 22-14 22 0v12" /></svg>
              <b>Parametric skeleton</b>
              <span>97 letters drawn as centre lines. Change weight, width, contrast and slant for all of them at once.</span>
            </button>
            <button type="button" class="choice" aria-pressed={start() === "blank"} onClick={() => setStart("blank")}>
              <svg class="glyph-demo" viewBox="0 0 120 44" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"><path d="M10 32c6-22 14-26 16-14s-6 20 2 18 10-24 14-20-2 18 6 16c6-2 8-16 14-14 5 2-1 14 5 14 8 0 10-20 18-20 6 0 2 16 10 16" /></svg>
              <b>Blank, for handwriting</b>
              <span>Write each letter with Apple Pencil, a stylus or your mouse. Umlauts build themselves.</span>
            </button>
          </div>
        </div>
        <div class="modal-foot">
          <button type="button" class="btn" onClick={props.onClose}>Cancel</button>
          <button type="submit" class="btn btn-primary" disabled={busy()}>
            <Icon name="plus" /> Create font
          </button>
        </div>
      </form>
    </Modal>
  );
}
