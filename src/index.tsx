import { render } from "solid-js/web";
import "@fontsource-variable/inter";
import "./styles/geist-mono.css";
import "./styles/app.css";
import "./lib/theme";
import { App } from "./App";

render(() => <App />, document.getElementById("root")!);
