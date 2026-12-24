import { render } from "preact";
import "@torneo/ui/estilos.css";
import { App } from "./app.tsx";
import { registrarServiceWorker } from "./pwa/actualizacion.tsx";

render(<App />, document.getElementById("app")!);
registrarServiceWorker();
