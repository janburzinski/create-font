import { Show, createSignal } from "solid-js";
import type { FontDoc } from "../types/font";
import type { TextImageOptions } from "../lib/text-image";
import { Menu } from "./ui/Menu";
import { Icon } from "./ui/Icon";
import { toast } from "../lib/toasts";
import { play } from "../lib/sound";
import { track } from "../lib/analytics";

export interface ImageChoice {
  label: string;
  format: "svg" | "png";
  ink: string;
  background?: string;
}

/** Downloads what's typed, set in the font, as an SVG or a PNG. */
export function TextImageButton(props: {
  doc: FontDoc;
  text: () => string;
  layout: () => Omit<TextImageOptions, "ink" | "background">;
  choices: () => ImageChoice[];
  class?: string;
  /** just the icon, for tight toolbars */
  iconOnly?: boolean;
}) {
  let btn!: HTMLButtonElement;
  const [open, setOpen] = createSignal(false);
  const save = async (choice: ImageChoice) => {
    const text = props.text();
    if (!text.trim()) return toast("Type something first, then download it as an image.", "info");
    try {
      const { downloadTextImage } = await import("../lib/text-image");
      const missing = await downloadTextImage(props.doc, text, choice.format, { ...props.layout(), ink: choice.ink, background: choice.background });
      play("success");
      if (missing.length) {
        const list = missing.slice(0, 8).join(" ") + (missing.length > 8 ? " …" : "");
        toast(`Left out ${missing.length === 1 ? "a character" : `${missing.length} characters`} your font doesn't have: ${list}`, "info");
      }
      track("text_image_downloaded", { format: choice.format, background: !!choice.background });
    } catch {
      toast("Could not make the image.", "error");
    }
  };
  return (
    <>
      <button
        ref={btn}
        class={props.class ?? "btn btn-sm"}
        classList={{ "btn-icon": !!props.iconOnly }}
        aria-haspopup="menu"
        aria-expanded={open()}
        aria-label="Download as image"
        title="Download the text as an image"
        onPointerEnter={() => void import("../lib/text-image")}
        onFocus={() => void import("../lib/text-image")}
        onClick={() => setOpen(!open())}
      >
        <Icon name="download" />
        <Show when={!props.iconOnly}>Image</Show>
      </button>
      <Show when={open()}>
        <Menu
          anchor={btn}
          label="Download as image"
          anchorToggles
          onClose={() => setOpen(false)}
          items={props.choices().map((c) => ({ label: c.label, hint: c.format.toUpperCase(), silent: true, onSelect: () => void save(c) }))}
        />
      </Show>
    </>
  );
}