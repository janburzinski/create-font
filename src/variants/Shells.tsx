import { Show, type Component, type JSX } from "solid-js";
import { Dynamic } from "solid-js/web";
import { AppSettings } from "../components/AppChrome";
import { Icon } from "../components/ui/Icon";
import type { SectionsKind } from "../components/TopBar";
import "./variants.css";

type Sections = Component<{ kind: SectionsKind }> | undefined;

/** Rail: the sections stand in a column on the left; the top header keeps only the name and actions. */
export function Rail(props: { sections: Sections; inFont: boolean }) {
  return (
    <aside class="rail">
      <a class="rail-home" href="#/" aria-label="All fonts" title="All fonts" aria-current={props.inFont ? undefined : "page"}>
        <Icon name="grid" />
        <span aria-hidden="true">Fonts</span>
      </a>
      <Show when={props.inFont && props.sections}>
        <span class="rail-rule" />
        <Dynamic component={props.sections} kind="rail" />
      </Show>
      <div class="rail-end">
        <AppSettings />
      </div>
    </aside>
  );
}

/** Dock: the sections float at the bottom, in thumb reach on a tablet. */
export function Dock(props: { sections: Sections }): JSX.Element {
  return (
    <Show when={props.sections}>
      <div class="dock">
        <Dynamic component={props.sections} kind="dock" />
      </div>
    </Show>
  );
}
