// RF-ACC-07 · Qué accesos dejó de tener la propia cuenta entre dos consultas. Solo informa: la autorización la decide siempre el servidor.
export interface AccesosPropios {
  globales: { rol: string }[];
  por_torneo: { rol: string; torneo_id: string; torneo: string; equipo: string | null; desde: string }[];
}
export interface AccesoPerdido { rol: string; torneo_id: string | null; torneo: string | null; equipo: string | null }

export function accesosPerdidos(antes: AccesosPropios, ahora: AccesosPropios): AccesoPerdido[] {
  const globales = antes.globales.filter((g) => !ahora.globales.some((x) => x.rol === g.rol)).map((g) => ({ rol: g.rol, torneo_id: null, torneo: null, equipo: null }));
  const sinOrganizador = globales.some((g) => g.rol === "organizador");   // ya incluye sus asignaciones por torneo
  const torneos = antes.por_torneo.filter((t) => !(sinOrganizador && t.rol === "organizador")
    && !ahora.por_torneo.some((x) => x.rol === t.rol && x.torneo_id === t.torneo_id && (x.desde === t.desde || x.equipo === t.equipo)));   // misma asignación (aunque el equipo cambie de nombre) o el mismo equipo
  return [...globales, ...torneos.map(({ rol, torneo_id, torneo, equipo }) => ({ rol, torneo_id, torneo, equipo }))];
}

/** ¿La pantalla abierta depende de lo perdido? Si no, se avisa sin recargarla para no descartar lo que la persona esté escribiendo. */
export function pantallaAfectada(ruta: string, perdidos: AccesoPerdido[]): boolean {
  const [seccion, torneo] = ruta.split("/");
  if (["captura", "publico", "instalar", "invitacion", "ingresar", "mfa"].includes(seccion ?? "")) return false;   // la captura revalida al sincronizar (OFF-22)
  if (seccion === "torneos" && torneo) return perdidos.some((p) => p.torneo_id === null || p.torneo_id === torneo);
  return perdidos.length > 0;
}
