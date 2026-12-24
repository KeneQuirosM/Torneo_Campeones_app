import { ErrorApi } from "@torneo/client";
import { borrarKv, clavesKv, escribirKv, leerKv } from "../offline/almacen.ts";

// RF-PUB-06 / PU-18: red primero; sin conexión, la última versión PÚBLICA visitada con su hora. Solo respuestas de los contratos públicos (sin sesión ni
// nombres de personas). Límite de antigüedad: 7 días. Si el servidor responde que un torneo ya no está publicado, su copia se borra de este dispositivo.
const PREFIJO = "pub:", MAX_ANTIGUEDAD = 7 * 24 * 3600_000, MAX_COPIAS = 40;
interface Copia<T> { guardado_en: number; datos: T }
export interface Lectura<T> { datos: T; copia: boolean }

export async function conCopia<T>(clave: string, pedir: () => Promise<T>): Promise<Lectura<T>> {
  try {
    const datos = await pedir();
    void guardar(clave, datos);
    return { datos, copia: false };
  } catch (e) {
    if (!(e instanceof ErrorApi) || e.codigo !== "sin_conexion") throw e;
    const c = await leerKv<Copia<T>>(PREFIJO + clave);
    if (!c) throw e;
    if (Date.now() - c.guardado_en > MAX_ANTIGUEDAD) { await borrarKv(PREFIJO + clave); throw e; }
    return { datos: c.datos, copia: true };
  }
}
async function guardar(clave: string, datos: unknown): Promise<void> {
  await escribirKv(PREFIJO + clave, { guardado_en: Date.now(), datos });
  const claves = await clavesKv(PREFIJO);
  if (claves.length <= MAX_COPIAS) return;
  const edades = await Promise.all(claves.map(async (k) => ({ k, t: (await leerKv<Copia<unknown>>(k))?.guardado_en ?? 0 })));
  for (const { k } of edades.sort((a, b) => a.t - b.t).slice(0, claves.length - MAX_COPIAS)) await borrarKv(k);
}
/** Borra las copias de un torneo que dejó de estar publicado. */
export async function olvidarTorneo(id: string): Promise<void> {
  for (const k of await clavesKv(PREFIJO)) if (k.includes(id)) await borrarKv(k);
}
/** Tras leer la lista vigente: ninguna copia de un torneo que ya no figura en ella. */
export async function conservarSolo(ids: string[]): Promise<void> {
  for (const k of await clavesKv(PREFIJO)) { const id = k.split(":")[2]; if (id && !ids.includes(id)) await borrarKv(k); }
}
