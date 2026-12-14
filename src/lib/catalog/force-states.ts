/**
 * Lets the design system show :hover, :focus and :active without a pointer or keyboard: every rule in the page's
 * stylesheets that uses one of them is copied with a class in its place (.ds-hover, .ds-focus, .ds-active), so
 * adding the class to an element draws it exactly as the real state would. Nothing in the app's CSS changes.
 */
const STATE = /:(hover|focus-visible|focus|active)(?![\w-])/;
const SWAPS: [RegExp, string][] = [
  [/:hover(?![\w-])/g, ".ds-hover"],
  [/:focus-visible(?![\w-])/g, ".ds-focus"],
  [/:focus(?![\w-])/g, ".ds-focus"],
  [/:active(?![\w-])/g, ".ds-active"],
];

/** Splits a selector list on its top-level commas, leaving :is(a, b) whole. */
function selectors(list: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of list) {
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      out.push(current.trim());
      current = "";
    } else current += ch;
  }
  if (current.trim()) out.push(current.trim());
  return out;
}

function rewrite(rules: CSSRuleList): string {
  let css = "";
  for (const rule of Array.from(rules)) {
    if (rule instanceof CSSStyleRule) {
      const forced = selectors(rule.selectorText).filter((s) => STATE.test(s)).map((s) => SWAPS.reduce((acc, [from, to]) => acc.replace(from, to), s));
      if (forced.length) css += `${forced.join(", ")} { ${rule.style.cssText} }\n`;
    } else if (rule instanceof CSSMediaRule) {
      const inner = rewrite(rule.cssRules);
      if (inner) css += `@media ${rule.conditionText} { ${inner} }\n`;
    } else if (rule instanceof CSSSupportsRule) {
      const inner = rewrite(rule.cssRules);
      if (inner) css += `@supports ${rule.conditionText} { ${inner} }\n`;
    }
  }
  return css;
}

let sheet: CSSStyleSheet | undefined;

/** Builds the forced-state rules from the stylesheets loaded so far; call again after more load. */
export function installForcedStates() {
  let css = "";
  for (const s of Array.from(document.styleSheets)) {
    try {
      css += rewrite(s.cssRules);
    } catch {
      // a stylesheet from another origin can't be read; ours are all same-origin
    }
  }
  if (!sheet) {
    sheet = new CSSStyleSheet();
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  }
  sheet.replaceSync(css);
}
