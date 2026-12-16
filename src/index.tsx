import { render } from "solid-js/web";
import "@fontsource-variable/inter";
import "./styles/geist-mono.css";
import "./styles/app.css";
import "./lib/app/theme";
import { App } from "./App";

// After a deploy, a tab opened earlier can ask for a code file that no longer exists.
// Reload once so it picks up the new version (unsaved changes are kept as a draft).
window.addEventListener("vite:preloadError", (event) => {
  const last = Number(sessionStorage.getItem("create:reloaded-for-update") || 0);
  if (Date.now() - last < 10_000) return;
  sessionStorage.setItem("create:reloaded-for-update", String(Date.now()));
  event.preventDefault();
  location.reload();
});

const root = document.getElementById("root")!;
// /design and /design/<page>: the design system, in its own chunk
if (/^\/design(\/|$)/.test(location.pathname)) void import("./views/DesignSystem").then(({ DesignSystem }) => render(() => <DesignSystem />, root));
else render(() => <App />, root);
