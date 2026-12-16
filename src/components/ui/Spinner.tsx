/** Something is loading. Inside .center-fill it appears only after a quarter second. */
export function Spinner(props: { label?: string }) {
  return <div class="spinner" role="status" aria-label={props.label ?? "Loading"} />;
}
