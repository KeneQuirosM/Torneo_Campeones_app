// SOLO DESARROLLO. Rutas de 5B: POST /rpc/<operacion>. Cada operación declara un esquema CERRADO de campos:
// los campos desconocidos se rechazan (422) y NADA que envíe el cliente determina identidad, rol, ámbito ni nivel de 2FA
// (esos datos salen de los reclamos validados por la pasarela). La autorización la decide siempre la base de datos.

export type Esquema = Record<string, Campo>;
type Campo =
  | { t: "uuid"; opcional?: boolean }
  | { t: "texto"; max: number; opcional?: boolean }
  | { t: "entero"; min: number; max: number; opcional?: boolean }
  | { t: "bool"; opcional?: boolean }
  | { t: "fecha"; opcional?: boolean }
  | { t: "lista_texto"; maxItems: number; maxLargo: number; opcional?: boolean };

export interface Operacion { funcion: string; esquema: Esquema }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id = { t: "uuid" } as const;
const paginacion: Esquema = {
  limite: { t: "entero", min: 1, max: 100, opcional: true },
  cursor: { t: "texto", max: 100, opcional: true },
};

// Orden de `esquema` = orden de los argumentos de la función SQL.
export const OPERACIONES_5B: Record<string, Operacion> = {
  crear_torneo: { funcion: "crear_torneo", esquema: {
    clave_idempotencia: id, nombre: { t: "texto", max: 120 }, temporada: { t: "texto", max: 20 },
    descripcion: { t: "texto", max: 600, opcional: true }, vueltas: { t: "entero", min: 1, max: 2 } } },
  listar_torneos: { funcion: "listar_torneos", esquema: { ...paginacion } },
  obtener_torneo: { funcion: "obtener_torneo", esquema: { torneo_id: id } },
  listar_reglamentos: { funcion: "listar_reglamentos", esquema: { torneo_id: id, ...paginacion } },
  crear_version_reglamento: { funcion: "crear_version_reglamento", esquema: {
    torneo_id: id, version_base: { t: "entero", min: 1, max: 1_000_000 }, criterios: { t: "lista_texto", maxItems: 5, maxLargo: 40 },
    wo_activo: { t: "bool" }, wo_marcador_ganador: { t: "entero", min: 0, max: 99 }, wo_marcador_perdedor: { t: "entero", min: 0, max: 99 },
    motivo: { t: "texto", max: 300 } } },
  inscribir_equipo: { funcion: "inscribir_equipo", esquema: {
    torneo_id: id, nombre: { t: "texto", max: 100 }, abreviatura: { t: "texto", max: 10 },
    color_principal: { t: "texto", max: 7 }, color_secundario: { t: "texto", max: 7 } } },
  listar_equipos: { funcion: "listar_equipos", esquema: { torneo_id: id, ...paginacion } },
  obtener_equipo: { funcion: "obtener_equipo", esquema: { inscripcion_id: id } },
  corregir_equipo: { funcion: "corregir_equipo", esquema: {
    inscripcion_id: id, version_base: { t: "entero", min: 1, max: 1_000_000 }, nombre: { t: "texto", max: 100 },
    abreviatura: { t: "texto", max: 10 }, color_principal: { t: "texto", max: 7 }, color_secundario: { t: "texto", max: 7 } } },
  listar_asignaciones: { funcion: "listar_asignaciones", esquema: { torneo_id: id, ...paginacion } },
  listar_candidatos_organizador: { funcion: "listar_candidatos_organizador", esquema: { torneo_id: id } },
  asignar_organizador: { funcion: "asignar_organizador", esquema: { torneo_id: id, usuario_id: id, motivo: { t: "texto", max: 300 } } },
  revocar_organizador: { funcion: "revocar_organizador", esquema: { torneo_id: id, usuario_id: id, motivo: { t: "texto", max: 300 } } },
  consultar_permisos: { funcion: "consultar_permisos", esquema: { torneo_id: { t: "uuid", opcional: true } } },
};

export class EntradaInvalida extends Error {}

/** Valida el cuerpo contra el esquema cerrado y devuelve los argumentos posicionales (null si faltan los opcionales). */
export function validar(esquema: Esquema, cuerpo: Record<string, unknown>): unknown[] {
  for (const k of Object.keys(cuerpo)) if (!Object.hasOwn(esquema, k)) throw new EntradaInvalida("campo_no_permitido");
  const args: unknown[] = [];
  for (const [nombre, campo] of Object.entries(esquema)) {
    const v = Object.hasOwn(cuerpo, nombre) ? cuerpo[nombre] : undefined;
    if (v === undefined || v === null) {
      if (!campo.opcional) throw new EntradaInvalida("campo_obligatorio");
      args.push(null); continue;
    }
    switch (campo.t) {
      case "uuid": if (typeof v !== "string" || !UUID.test(v)) throw new EntradaInvalida("tipo"); args.push(v.toLowerCase()); break;
      case "texto": if (typeof v !== "string" || v.length > campo.max) throw new EntradaInvalida("tipo"); args.push(v); break;
      case "entero": if (typeof v !== "number" || !Number.isInteger(v) || v < campo.min || v > campo.max) throw new EntradaInvalida("tipo"); args.push(v); break;
      case "bool": if (typeof v !== "boolean") throw new EntradaInvalida("tipo"); args.push(v); break;
      case "fecha": {   // AAAA-MM-DD y que exista en el calendario
        if (typeof v !== "string" || !/^20\d{2}-\d{2}-\d{2}$/.test(v)) throw new EntradaInvalida("tipo");
        const d = new Date(`${v}T00:00:00Z`);
        if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw new EntradaInvalida("tipo");
        args.push(v); break;
      }
      case "lista_texto":
        if (!Array.isArray(v) || v.length > campo.maxItems || v.some((x) => typeof x !== "string" || x.length > campo.maxLargo)) throw new EntradaInvalida("tipo");
        args.push(v); break;
    }
  }
  return args;
}

export const sqlOperacion = (op: Operacion): string =>
  `SELECT app.${op.funcion}(${Object.keys(op.esquema).map((_, i) => `$${i + 1}`).join(", ")}) AS r`;
