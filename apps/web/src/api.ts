import { crearCliente } from "@torneo/client";

// Configuración en la compilación. SIN configuración explícita la autenticación NO está disponible (falla cerrado):
// el emisor de desarrollo solo se enlaza en compilaciones marcadas VITE_MODO_DESARROLLO=1 y nunca por defecto.
export const MODO_DESARROLLO = import.meta.env.VITE_MODO_DESARROLLO === "1";
const base = import.meta.env.VITE_API_BASE ?? (MODO_DESARROLLO ? "http://127.0.0.1:8787" : "");
const authBase = import.meta.env.VITE_AUTH_BASE ?? (MODO_DESARROLLO ? `${base}/dev-auth` : "");
export const AUTENTICACION_CONFIGURADA = authBase !== "" && base !== "";
export const api = crearCliente({ authBase, rpcBase: `${base}/rpc`, publicoBase: `${base}/publico` });
