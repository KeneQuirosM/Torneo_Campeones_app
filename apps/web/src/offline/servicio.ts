// Servicio de sin conexión (5E-3): conectividad, cola persistente, sincronización y preparación del dispositivo. Un único objeto por pestaña.
// Una operación local pendiente NUNCA es un resultado oficial; al sincronizar, PostgreSQL vuelve a validar sesión, permisos, versión e idempotencia.
import { Cola, resumenAlCapturar, MAX_LOTE, SesionInvalida, SinConexion, esperaReintento, relojDesfasado, sincronizar, type InformeSync, type NuevaOp, type OperacionLocal } from "@torneo/domain";
import { ErrorApi } from "@torneo/client";
import { api } from "../api.ts";
import { esSesionPerdida } from "../comun.ts";
import { AlmacenIndexedDb, borrarConstancia, borrarPreparacion, guardarConstancia, guardarPreparacion, leerConstancia, leerPreparacion, type Constancia, type PartidoPreparado, type Preparacion } from "./almacen.ts";

export interface EstadoServicio {
  listo: boolean; usuario: string | null; enLinea: boolean; sincronizando: boolean; sesion: boolean; pendientes: number; enConflicto: number; rechazadas: number; confirmadas: number;
  ultimo: InformeSync | null; ultimoError: string | null; desfaseReloj: boolean; persistente: boolean; almacenamientoPersistente: boolean | null; preparacion: Preparacion | null; vencidas: Constancia | null; version: number;
}
const inicial: EstadoServicio = { listo: false, usuario: null, enLinea: true, sincronizando: false, sesion: true, pendientes: 0, enConflicto: 0, rechazadas: 0, confirmadas: 0,
  ultimo: null, ultimoError: null, desfaseReloj: false, persistente: true, almacenamientoPersistente: null, preparacion: null, vencidas: null, version: 0 };

const subOf = (token: string): string | null => {
  try { const p = JSON.parse(atob(token.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/"))) as { sub?: unknown }; return typeof p.sub === "string" ? p.sub : null; } catch { return null; }
};
const nuevoId = (): string => (typeof crypto.randomUUID === "function" ? crypto.randomUUID() : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (Number(c) ^ (crypto.getRandomValues(new Uint8Array(1))[0]! & (15 >> (Number(c) / 4)))).toString(16)));

class Servicio {
  estado: EstadoServicio = { ...inicial, enLinea: typeof navigator === "undefined" ? true : navigator.onLine };
  cola: Cola | null = null;
  private token: string | null = null;
  private suscritos = new Set<() => void>();
  private temporizador: ReturnType<typeof setTimeout> | null = null;
  private fallos = 0;
  private enMarcha = false;
  private almacen = new AlmacenIndexedDb();
  constructor() {
    if (typeof window !== "undefined") {
      window.addEventListener("online", () => { this.poner({ enLinea: true }); void this.sincronizar(); });
      window.addEventListener("offline", () => this.poner({ enLinea: false }));
    }
  }
  suscribir(f: () => void): () => void { this.suscritos.add(f); return () => { this.suscritos.delete(f); }; }
  private poner(p: Partial<EstadoServicio>): void {
    const r = this.cola?.resumen();
    this.estado = { ...this.estado, ...p, ...(r ? { pendientes: r.pendiente + r.enviando, enConflicto: r.en_conflicto, rechazadas: r.rechazada, confirmadas: r.confirmada } : {}), persistente: this.almacen.persistente, version: this.estado.version + 1 };
    for (const f of this.suscritos) f();
  }
  /** Se llama al iniciar sesión (o al restablecer el token tras el segundo factor). La cola solo se abre para el usuario del token. */
  async iniciar(token: string): Promise<void> {
    const usuario = subOf(token);
    this.token = token;
    if (!usuario) return;
    if (this.estado.usuario !== usuario || !this.cola) {
      this.cola = await Cola.abrir(this.almacen, usuario);
      await this.cola.recuperarEnviando();
      const dep = await this.cola.depurar();     // OFF-10: retención máxima 30 días, con constancia mínima
      let vencidas = (await leerConstancia(usuario)) ?? null;
      if (dep.constancia.length > 0) { vencidas = { cantidad: (vencidas?.cantidad ?? 0) + dep.constancia.length, fecha: Date.now() }; await guardarConstancia(usuario, vencidas); }
      this.poner({ usuario, listo: true, preparacion: (await leerPreparacion(usuario)) ?? null, vencidas, ultimoError: null });
      void this.pedirPersistencia();
    }
    this.poner({ sesion: true, enLinea: navigator.onLine });   // un inicio de sesión exitoso acaba de hablar con el servidor
    void this.sincronizar();     // OFF-05: al abrir la app / volver a iniciar sesión
  }
  /** Sin sesión válida: la captura sigue disponible, pero no se sincroniza (OFF-23). */
  perderSesion(): void { this.token = null; this.poner({ sesion: false }); }
  cerrar(): void { this.token = null; this.cola = null; if (this.temporizador) clearTimeout(this.temporizador); this.estado = { ...inicial, enLinea: navigator.onLine }; for (const f of this.suscritos) f(); }
  private async pedirPersistencia(): Promise<void> {
    try { const ok = (await navigator.storage?.persist?.()) ?? null; this.poner({ almacenamientoPersistente: ok }); } catch { this.poner({ almacenamientoPersistente: null }); }
  }
  async capturar(n: NuevaOp): Promise<OperacionLocal> {
    if (!this.cola) throw new Error("sin_cola");
    const p = this.estado.preparacion?.partidos.find((x) => x.partido_id === n.partido_id);
    const resumen = p ? resumenAlCapturar({ local: p.local.abreviatura, visitante: p.visitante.abreviatura, base: p.base }, this.cola.deUsuario(n.partido_id), n) : null;
    const o = await this.cola.agregar({ ...n, meta: { ...n.meta, ...(resumen ? { resumen } : {}) } }, nuevoId());
    this.poner({});
    if (this.estado.enLinea) void this.sincronizar();     // con conexión, se envía enseguida (se conserva la confirmación local primero)
    return o;
  }
  async deshacer(id: string): Promise<boolean> { const ok = (await this.cola?.deshacer(id)) ?? false; this.poner({}); return ok; }
  async reaplicar(id: string): Promise<void> { await this.cola?.reaplicar(id); this.poner({}); void this.sincronizar(); }
  async cambiarJugador(id: string, jugador: string): Promise<void> { await this.cola?.cambiarJugador(id, jugador); this.poner({}); void this.sincronizar(); }
  async descartar(id: string): Promise<number> { const n = (await this.cola?.descartar(id)) ?? 0; this.poner({}); return n; }
  async eliminarTodoLocal(): Promise<void> { await this.cola?.eliminarTodo(); if (this.estado.usuario) { await borrarPreparacion(this.estado.usuario); await borrarConstancia(this.estado.usuario); } this.poner({ preparacion: null, vencidas: null }); }
  async constanciaLeida(): Promise<void> { if (this.estado.usuario) await borrarConstancia(this.estado.usuario); this.poner({ vencidas: null }); }
  /** OFF-02: prepara el dispositivo con los partidos asignados (solo datos mínimos; sin nombres de jugadores). */
  async preparar(): Promise<void> {
    if (!this.token || !this.estado.usuario) throw new ErrorApi("token_invalido", 401);
    const tk = this.token;
    const mis = await api.misPartidos(tk);
    const partidos: PartidoPreparado[] = [];
    for (const i of mis.items) {
      if (!["programado", "en_juego", "suspendido"].includes(i.partido.estado)) continue;
      const ev = await api.listarEventos(tk, i.torneo.id, i.partido.id);
      partidos.push({ torneo_id: i.torneo.id, torneo: i.torneo.nombre, partido_id: i.partido.id, jornada: i.partido.jornada,
        local: { id: i.partido.local.id, abreviatura: i.partido.local.abreviatura, nombre: i.partido.local.nombre }, visitante: { id: i.partido.visitante.id, abreviatura: i.partido.visitante.abreviatura, nombre: i.partido.visitante.nombre },
        base: { estado: i.partido.estado, goles_local: i.partido.goles_local, goles_visitante: i.partido.goles_visitante, version: i.partido.version },
        jugadores: ev.jugadores.map((j) => ({ id: j.id, dorsal: j.dorsal, etiqueta: j.etiqueta, inscripcion_id: j.inscripcion_id })) });
    }
    const prep: Preparacion = { usuario: this.estado.usuario, preparado_en: Date.now(), partidos };
    const ok = await guardarPreparacion(prep);
    this.poner({ preparacion: prep, ultimoError: ok ? null : "No se pudo guardar en este dispositivo: el almacenamiento local no está disponible." });
  }
  /** Tras confirmar o chocar, el último estado oficial devuelto por el servidor pasa a ser la base mostrada (nunca al revés). */
  private async refrescarBase(partidoId: string, resultados: { estado: string; partido: { estado: string; goles_local: number | null; goles_visitante: number | null; version: number } | null }[]): Promise<void> {
    const ult = [...resultados].reverse().find((x) => (x.estado === "confirmada" || x.estado === "en_conflicto") && x.partido);
    const prep = this.estado.preparacion;
    if (!ult?.partido || !prep) return;
    const partidos = prep.partidos.map((p) => (p.partido_id === partidoId ? { ...p, base: { estado: ult.partido!.estado, goles_local: ult.partido!.goles_local, goles_visitante: ult.partido!.goles_visitante, version: ult.partido!.version } } : p));
    const nueva = { ...prep, partidos };
    await guardarPreparacion(nueva);
    this.poner({ preparacion: nueva });
  }
  /** Sincroniza ahora: un lote contiguo por partido, en orden. Seguro de repetir (idempotente en el servidor). */
  async sincronizar(): Promise<InformeSync | null> {
    if (!this.cola || this.enMarcha) return null;
    if (this.temporizador) { clearTimeout(this.temporizador); this.temporizador = null; }
    if (!this.token) { this.poner({ sesion: false }); return null; }
    if (this.cola.pendientes().length === 0) { this.fallos = 0; return null; }
    if (!navigator.onLine) { this.poner({ enLinea: false }); this.programar(); return null; }
    const tk = this.token;
    this.enMarcha = true; this.poner({ sincronizando: true });
    let inf: InformeSync | null = null;
    try {
      inf = await sincronizar(this.cola, {
        enviar: async (par, lote) => {
          try {
            const r = await api.sincronizarLote(tk, par.torneo_id, par.partido_id, lote[0]!.serie, lote.slice(0, MAX_LOTE).map((o) => ({ clave_idempotencia: o.id, secuencia: o.secuencia, tipo: o.tipo, operacion: o.operacion, version_base: o.version_base, datos: o.datos })));
            // Solo el conflicto de versión trae el estado oficial; en los demás se consulta, para que la persona compare antes de decidir (OFF-09).
            const choque = r.resultados.find((x) => x.estado === "en_conflicto" && !x.partido);
            if (choque) choque.partido = (await api.misPartidos(tk).catch(() => null))?.items.find((i) => i.partido.id === par.partido_id)?.partido ?? null;
            await this.refrescarBase(par.partido_id, r.resultados);
            if (relojDesfasado(r.hora_servidor, Date.now())) this.poner({ desfaseReloj: true });
            return r.resultados.map((x) => ({ clave: x.clave, secuencia: x.secuencia, estado: x.estado, codigo: x.codigo, motivo: x.motivo, repetida: x.repetida, version_servidor: x.version_servidor, partido: x.partido, cambio_ajeno: x.cambio_ajeno === true }));
          } catch (e) {
            if (e instanceof ErrorApi && e.codigo === "sin_conexion") throw new SinConexion();
            if (esSesionPerdida(e)) throw new SesionInvalida();
            throw e;
          }
        },
      });
      this.fallos = inf.interrumpida === "sin_conexion" ? this.fallos + 1 : 0;
      this.poner({ ultimo: inf, enLinea: inf.interrumpida !== "sin_conexion", sesion: inf.interrumpida !== "sesion", ultimoError: null });
      if (inf.interrumpida === "sesion") this.token = null;
    } catch (e) {
      this.fallos++;
      this.poner({ ultimoError: e instanceof ErrorApi ? `No se pudo sincronizar (${e.codigo}). Se reintentará.` : "No se pudo sincronizar. Se reintentará." });
    } finally { this.enMarcha = false; this.poner({ sincronizando: false }); }
    if (this.cola.pendientes().length > 0 && this.token) this.programar();
    return inf;
  }
  /** OFF-05: reintento periódico con espera creciente (solo mientras la pestaña está abierta; no hay sincronización en segundo plano). */
  private programar(): void {
    if (this.temporizador) clearTimeout(this.temporizador);
    this.temporizador = setTimeout(() => { this.temporizador = null; void this.sincronizar(); }, esperaReintento(this.fallos + 1));
  }
}
export const sinConexion = new Servicio();
