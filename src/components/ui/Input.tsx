import { splitProps, type JSX } from "solid-js";
import type { InputProps } from "../../types/ui";

export function Input(props: InputProps) {
  const [own, rest] = splitProps(props, ["numeric", "class"]);
  return <input {...rest} class={["input", own.numeric ? "num-input" : "", own.class ?? ""].filter(Boolean).join(" ")} />;
}

export function Textarea(props: JSX.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const [own, rest] = splitProps(props, ["class"]);
  return <textarea {...rest} class={["input", own.class ?? ""].filter(Boolean).join(" ")} />;
}
