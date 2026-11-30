import { render } from "solid-js/web";
import "@fontsource-variable/inter";
import "@fontsource-variable/geist-mono";
import "./styles/app.css";
import "./lib/theme";
import { App } from "./App";

render(() => <App />, document.getElementById("root")!);
