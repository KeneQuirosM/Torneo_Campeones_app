// Almacenamiento local de la cola y de la preparación del dispositivo (OFF-02/OFF-03/OFF-17). IndexedDB cuando existe; si no, memoria (se pierde al cerrar).
// Solo se guarda lo mínimo: ids, versiones, marcador, abreviaturas, dorsal y etiqueta. Nunca nombres de jugadores, correos ni tokens (OFF-12).
import type { Almacen, OperacionLocal } from "@torneo/domain";
import { AlmacenMemoria } from "@torneo/domain";

const BD = "torneo-sin-conexion", VERSION = 1;
export interface PartidoPreparado {
  torneo_id: string; torneo: string; partido_id: string; jornada: number;
  local: { id: string; abreviatura: string; nombre: string }; visitante: { id: string; abreviatura: string; nombre: string };
  base: { estado: string; goles_local: number | null; goles_visitante: number | null; version: number };
  jugadores: { id: string; dorsal: number | null; etiqueta: string; inscripcion_id: string }[];
}
export interface Preparacion { usuario: string; preparado_en: number; partidos: PartidoPreparado[] }

function abrir(): Promise<IDBDatabase | null> {
  return new Promise((res) => {
    try {
      if (typeof indexedDB === "undefined") return res(null);
      const rq = indexedDB.open(BD, VERSION);
      rq.onupgradeneeded = () => { rq.result.createObjectStore("kv"); };
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => res(null);
      rq.onblocked = () => res(null);
    } catch { res(null); }
  });
}
export async function leerKv<T>(clave: string): Promise<T | undefined> {
  const db = await abrir(); if (!db) return undefined;
  return new Promise((res) => { try { const rq = db.transaction("kv").objectStore("kv").get(clave); rq.onsuccess = () => res(rq.result as T | undefined); rq.onerror = () => res(undefined); } catch { res(undefined); } });
}
export async function escribirKv(clave: string, valor: unknown): Promise<boolean> {
  const db = await abrir(); if (!db) return false;
  return new Promise((res) => { try { const tx = db.transaction("kv", "readwrite"); tx.objectStore("kv").put(valor, clave); tx.oncomplete = () => res(true); tx.onerror = () => res(false); tx.onabort = () => res(false); } catch { res(false); } });
}
export async function borrarKv(clave: string): Promise<void> {
  const db = await abrir(); if (!db) return;
  await new Promise<void>((res) => { try { const tx = db.transaction("kv", "readwrite"); tx.objectStore("kv").delete(clave); tx.oncomplete = () => res(); tx.onerror = () => res(); } catch { res(); } });
}

export async function clavesKv(prefijo: string): Promise<string[]> {
  const db = await abrir(); if (!db) return [];
  return new Promise((res) => { try { const rq = db.transaction("kv").objectStore("kv").getAllKeys(); rq.onsuccess = () => res(rq.result.map(String).filter((k) => k.startsWith(prefijo))); rq.onerror = () => res([]); } catch { res([]); } });
}
/** Operaciones de CUALQUIER usuario del dispositivo que el servidor aún no confirmó (solo el número; OFF-16). */
export const operacionesSinConfirmar = async (): Promise<number> => ((await leerKv<OperacionLocal[]>("cola")) ?? []).filter((o) => o.estado !== "confirmada").length;

/** Cola: un único registro versionado con TODAS las operaciones de TODOS los usuarios del dispositivo; la lógica de dominio las aísla por usuario. */
export class AlmacenIndexedDb implements Almacen {
  persistente = true;
  private respaldo = new AlmacenMemoria();
  async leer(): Promise<OperacionLocal[]> {
    const v = await leerKv<OperacionLocal[]>("cola");
    if (v === undefined) { this.persistente = (await abrir()) !== null; return this.respaldo.leer(); }
    return v;
  }
  async escribir(ops: OperacionLocal[]): Promise<void> {
    await this.respaldo.escribir(ops);
    const ok = await escribirKv("cola", ops);
    this.persistente = ok;
    if (!ok) throw new Error("almacenamiento_no_disponible");
  }
}
export const leerPreparacion = (usuario: string): Promise<Preparacion | undefined> => leerKv<Preparacion>(`prep:${usuario}`);
export const guardarPreparacion = (p: Preparacion): Promise<boolean> => escribirKv(`prep:${p.usuario}`, p);
/** OFF-10: constancia mínima de lo eliminado por vencimiento (solo cantidad y fecha), hasta que la persona la dé por leída. */
export interface Constancia { cantidad: number; fecha: number }
export const leerConstancia = (usuario: string): Promise<Constancia | undefined> => leerKv<Constancia>(`vencidas:${usuario}`);
export const guardarConstancia = (usuario: string, c: Constancia): Promise<boolean> => escribirKv(`vencidas:${usuario}`, c);
export const borrarConstancia = (usuario: string): Promise<void> => borrarKv(`vencidas:${usuario}`);
export const borrarPreparacion = (usuario: string): Promise<void> => borrarKv(`prep:${usuario}`);
