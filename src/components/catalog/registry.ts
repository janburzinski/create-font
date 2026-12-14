import { ColorsPage, IconsPage, ShapePage, TypographyPage } from "./pages/foundations";
import { ButtonPage, InputPage, KbdPage, PanelPage, RulerPage, SegmentedPage, SpinnerPage } from "./pages/primitives";
import { ChoicePage, DialogPage, MenuPage, PopoverPage, StatusPage, ToastPage } from "./pages/components";
import type { CatalogGroup, CatalogPage } from "../../types/catalog";

export const GROUPS: CatalogGroup[] = ["Foundations", "Primitives", "Components"];

/** Every page of /design, in sidebar order. */
export const PAGES: CatalogPage[] = [
  { slug: "colors", title: "Colors", group: "Foundations", summary: "Every colour is a CSS variable with a dark and a light value. Click a swatch to copy its variable.", Page: ColorsPage },
  { slug: "typography", title: "Typography", group: "Foundations", summary: "Inter for the interface, Geist Mono for numbers, values and keys.", Page: TypographyPage },
  { slug: "shape", title: "Radius, shadows, motion", group: "Foundations", summary: "Corner radii, the few shadows, and how fast things move.", Page: ShapePage },
  { slug: "icons", title: "Icons", group: "Foundations", summary: "Line icons on a 24px grid. Click one to copy it.", Page: IconsPage },
  { slug: "button", title: "Button", group: "Primitives", summary: "The control for actions: five variants, three sizes, with or without an icon.", Page: ButtonPage },
  { slug: "segmented", title: "Segmented control", group: "Primitives", summary: "Picks one of a few options that are all visible at once: themes, tools, preview modes.", Page: SegmentedPage },
  { slug: "input", title: "Input", group: "Primitives", summary: "Text and number fields, sunken into the surface, outlined in the accent colour on focus.", Page: InputPage },
  { slug: "ruler", title: "Ruler slider", group: "Primitives", summary: "The slider for font parameters, with a ruler to read the value against.", Page: RulerPage },
  { slug: "kbd", title: "Kbd and chip", group: "Primitives", summary: "Keys for shortcuts, and chips for short values like code points.", Page: KbdPage },
  { slug: "panel", title: "Panel", group: "Primitives", summary: "The raised surface for grouped content: cards and lists.", Page: PanelPage },
  { slug: "spinner", title: "Spinner", group: "Primitives", summary: "Shows that something is loading.", Page: SpinnerPage },
  { slug: "menu", title: "Menu", group: "Components", summary: "A list of actions or choices that drops down from a button.", Page: MenuPage },
  { slug: "popover", title: "Popover", group: "Components", summary: "A small panel anchored to a button that doesn't block the page, used for confirmations.", Page: PopoverPage },
  { slug: "dialog", title: "Dialog", group: "Components", summary: "A modal sheet for tasks that need full attention: exporting, font info, a new font.", Page: DialogPage },
  { slug: "toast", title: "Toast", group: "Components", summary: "A short message at the bottom of the window, with an optional action.", Page: ToastPage },
  { slug: "choice", title: "Choice card", group: "Components", summary: "Large options with a title and a sentence, for a decision made once.", Page: ChoicePage },
  { slug: "status", title: "Status", group: "Components", summary: "Small indicators in the top bar: an agent at work, and saving problems.", Page: StatusPage },
];
