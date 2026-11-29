import { createEffect, onCleanup, type JSX } from "solid-js";

export function Modal(props: { open: boolean; onClose: () => void; children: JSX.Element; labelledby?: string }) {
  let el!: HTMLDialogElement;
  createEffect(() => {
    if (props.open && !el.open) el.showModal();
    if (!props.open && el.open) el.close();
  });
  onCleanup(() => el?.open && el.close());
  return (
    <dialog
      ref={el}
      class="modal"
      aria-labelledby={props.labelledby}
      onClose={() => props.onClose()}
      onClick={(e) => {
        if (e.target === el) props.onClose();
      }}
    >
      {props.open && props.children}
    </dialog>
  );
}
