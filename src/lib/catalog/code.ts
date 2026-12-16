import { toast } from "../app/toasts";

/** A JSX tag for the code shown under an example: false, empty and missing props are left out. */
export function jsx(tag: string, props: Record<string, unknown>, children?: string) {
  const attrs = Object.entries(props)
    .filter(([, v]) => v !== false && v !== undefined && v !== null && v !== "")
    .map(([k, v]) => (v === true ? k : typeof v === "string" ? `${k}="${v}"` : `${k}={${JSON.stringify(v)}}`));
  const open = attrs.length ? `<${tag} ${attrs.join(" ")}` : `<${tag}`;
  return children ? `${open}>${children}</${tag}>` : `${open} />`;
}

export async function copyText(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast(`${what} copied`);
  } catch {
    toast("Couldn't copy. Select the text and copy it instead.", "error");
  }
}
