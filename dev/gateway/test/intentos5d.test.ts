// 5D · P-A con transacciones REALES e independientes (base torneo_test_gw, datos sintéticos): el intento se confirma antes de evaluar,
// la operación denegada se revierte sin cambios parciales y su rechazo queda registrado en una unidad aparte que un rollback no elimina.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { RAIZ } from "../../scripts/comun.ts";
import type { Fixtures } from "../../scripts/sembrar.ts";
import { cargarConfig } from "../src/config.ts";
import { BaseDatos } from "../src/db.ts";
import { ejecutarConIntento, huellaSolicitud, canonico } from "../src/intentos.ts";
import type { Reclamos } from "../src/jwt.ts";
import { iniciarPasarela, type Pasarela } from "../src/server.ts";
import { codigo, paso } from "../src/totp.ts";

const fx = JSON.parse(readFileSync(join(RAIZ, ".dev", "fixtures.torneo_test_gw.json"), "utf8")) as Fixtures;
const env = JSON.parse(readFileSync(join(RAIZ, ".dev", "env.json"), "utf8")) as { admin_password: string; host: string; port: number };
let pasarela: Pasarela, base: string, admin: pg.Client, bd: BaseDatos;
const u = (k: string) => fx.usuarios[k]!;
const post = async (ruta: string, token: string | undefined, cuerpo: unknown) => {
  const r = await fetch(base + ruta, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(cuerpo) });
  const t = await r.text();
  return { estado: r.status, json: t ? JSON.parse(t) : null };
};
const reclamosDe = async (k: string): Promise<Reclamos> => {
  const r = await post("/dev-auth/iniciar-sesion", undefined, { correo: u(k).correo, contrasena: u(k).contrasena });
  let token = r.json!["token"] as string;
  const v = await post("/dev-auth/mfa/verificar", token, { codigo: codigo(Buffer.from(u(k).secreto_hex!, "hex"), paso(Date.now(), 30), 6) });
  token = v.json!["token"] as string;
  return JSON.parse(Buffer.from(token.split(".")[1]!, "base64url").toString("utf8")) as Reclamos;
};

let torneo: string, f1: string, f2: string, org: Reclamos;
const op = (c: pg.PoolClient, intento: string, equipos: string[], falla = false) =>
  c.query<{ r: Record<string, unknown> }>("SELECT app.prueba_pa_op($1, $2, $3::uuid[], $4) AS r", [intento, torneo, equipos, falla]).then((x) => x.rows[0]!.r);
const cuenta = async (): Promise<number> => Number((await admin.query("SELECT count(*) AS n FROM app.prueba_pa")).rows[0].n);
const resultado = async (i: string) => (await admin.query("SELECT resultado, codigo, motivo FROM app.resultado_intento WHERE intento_id = $1", [i])).rows[0];

beforeAll(async () => {
  process.env["DEV_DB"] = "torneo_test_gw"; process.env["GATEWAY_PORT"] = "0";
  pasarela = await iniciarPasarela(cargarConfig());
  base = `http://127.0.0.1:${pasarela.puerto}`; bd = pasarela.bd;
  admin = new pg.Client({ host: env.host, port: env.port, user: "torneo_dev_admin", password: env.admin_password, database: "torneo_test_gw" });
  await admin.connect();
  const dueno = u("dueno_pa").id, orgId = u("organizador_pa").id;
  torneo = randomUUID(); f1 = randomUUID(); f2 = randomUUID();
  await admin.query("BEGIN");
  await admin.query("INSERT INTO app.torneo (id, nombre, temporada, vueltas, creado_por) VALUES ($1, $2, '2026', 1, $3)", [torneo, `Torneo PA ${torneo.slice(0, 6)}`, dueno]);
  await admin.query("INSERT INTO app.reglamento_version (torneo_id, version, criterios, motivo, actor_id, vigente) VALUES ($1, 1, ARRAY['resolucion_manual'], 'inicial', $2, true)", [torneo, dueno]);
  await admin.query("COMMIT");
  for (const [id, n, a] of [[f1, "Uno", "UNO"], [f2, "Dos", "DOS"]] as const)
    await admin.query("INSERT INTO app.inscripcion (id, torneo_id, nombre, abreviatura, color_principal, color_secundario, creado_por) VALUES ($1, $2, $3, $4, '#0A2358', '#FFFFFF', $5)", [id, torneo, `Equipo ${n} ${torneo.slice(0, 4)}`, a, dueno]);
  await admin.query("INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, origen, asignado_por, motivo_alta) VALUES ($1, $2, 'organizador', 'dueno', $3, 'sintético')", [torneo, orgId, dueno]);
  await admin.query("INSERT INTO app.rol_torneo (torneo_id, usuario_id, rol, inscripcion_id, origen, asignado_por, motivo_alta) VALUES ($1, $2, 'delegado', $3, 'dueno', $4, 'sintético')", [torneo, orgId, f1, dueno]);
  await admin.query("CREATE TABLE app.prueba_pa (n integer)");
  await admin.query(`CREATE FUNCTION app.prueba_pa_op(p_intento uuid, p_torneo uuid, p_equipos uuid[], p_falla boolean) RETURNS jsonb
    LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
    BEGIN
      INSERT INTO app.prueba_pa VALUES (1);
      PERFORM app.autorizar_5d(p_intento, 'partido.ajustar', p_torneo, p_equipos);
      IF p_falla THEN RAISE EXCEPTION 'fallo_inesperado' USING ERRCODE = 'TC409'; END IF;
      PERFORM app.registrar_ejecucion(p_intento);
      RETURN jsonb_build_object('ok', true);
    END $$`);
  await admin.query("GRANT EXECUTE ON FUNCTION app.prueba_pa_op(uuid, uuid, uuid[], boolean) TO authenticated");
  org = await reclamosDe("organizador_pa");
});
afterAll(async () => {
  await admin.query("DROP FUNCTION IF EXISTS app.prueba_pa_op(uuid, uuid, uuid[], boolean)");
  await admin.query("DROP TABLE IF EXISTS app.prueba_pa");
  await pasarela.cerrar(); await admin.end();
});

describe("P-A: unidades independientes con transacciones reales", () => {
  it("éxito: el cambio y el resultado 'ejecutada' se confirman juntos", async () => {
    const n0 = await cuenta();
    const { intento } = await ejecutarConIntento(bd, org, "partido.ajustar", torneo, { e: [f2] }, (c, i) => op(c, i, [f2]));
    expect(await cuenta()).toBe(n0 + 1);
    expect((await resultado(intento))?.resultado).toBe("ejecutada");
  });

  it("RT-14: la operación denegada se revierte SIN cambios parciales y el rechazo queda registrado aparte (evento y auditoría)", async () => {
    const n0 = await cuenta();
    const eventos0 = Number((await admin.query("SELECT count(*) AS n FROM app.evento_seguridad WHERE tipo = 'escalada.denegada' AND usuario_id = $1", [org.sub])).rows[0].n);
    let intento = "";
    const intentos0 = Number((await admin.query("SELECT count(*) AS n FROM app.intento_operacion WHERE usuario_id = $1", [org.sub])).rows[0].n);
    await expect(ejecutarConIntento(bd, org, "partido.ajustar", torneo, { e: [f1] }, (c, i) => { intento = i; return op(c, i, [f1]); }))
      .rejects.toMatchObject({ code: "TC403", message: "conflicto_interes" });
    expect(await cuenta()).toBe(n0);                                   // el INSERT previo a la autorización se deshizo con la unidad 2
    const filas = (await admin.query("SELECT id FROM app.intento_operacion WHERE usuario_id = $1", [org.sub])).rowCount;
    expect(filas).toBe(intentos0 + 1);                                 // el intento SÍ existe aunque la operación se revirtió
    const ult = (await admin.query("SELECT id FROM app.intento_operacion WHERE usuario_id = $1 ORDER BY creado_en DESC LIMIT 1", [org.sub])).rows[0].id as string;
    if (intento) expect(ult).toBe(intento);
    expect(await resultado(ult)).toMatchObject({ resultado: "denegada", codigo: "conflicto_interes", motivo: "rt14" });
    const eventos1 = Number((await admin.query("SELECT count(*) AS n FROM app.evento_seguridad WHERE tipo = 'escalada.denegada' AND usuario_id = $1", [org.sub])).rows[0].n);
    expect(eventos1).toBe(eventos0 + 1);
    expect(Number((await admin.query("SELECT count(*) AS n FROM app.auditoria WHERE accion = 'conflicto.rechazado' AND entidad_id = $1 AND torneo_id = $2", [ult, torneo])).rows[0].n)).toBe(1);
  });

  it("la operación multipartido con un equipo propio se rechaza completa; sobre otro equipo se permite", async () => {
    const n0 = await cuenta();
    await expect(ejecutarConIntento(bd, org, "partido.ajustar", torneo, { e: [f2, f1] }, (c, i) => op(c, i, [f2, f1]))).rejects.toMatchObject({ message: "conflicto_interes" });
    await expect(ejecutarConIntento(bd, org, "partido.ajustar", torneo, { e: null }, (c, i) => op(c, i, null as unknown as string[]))).rejects.toMatchObject({ message: "conflicto_interes" });
    expect(await cuenta()).toBe(n0);
  });

  it("un fallo no relacionado con permisos también revierte todo y cierra el intento como 'fallida' (sin evento de seguridad)", async () => {
    const n0 = await cuenta();
    let intento = "";
    await expect(ejecutarConIntento(bd, org, "partido.ajustar", torneo, { f: 1 }, (c, i) => { intento = i; return op(c, i, [f2], true); })).rejects.toMatchObject({ code: "TC409" });
    expect(await cuenta()).toBe(n0);
    expect(await resultado(intento)).toMatchObject({ resultado: "fallida", codigo: "fallo_inesperado" });
  });

  it("si la unidad 3 no puede escribir (sesión revocada), el intento queda SIN resultado y es detectable; nada se perdió", async () => {
    const r2 = await reclamosDe("organizador2_pa");
    let intento = "";
    await expect(ejecutarConIntento(bd, r2, "partido.ajustar", torneo, { x: 1 }, async (c, i) => {
      intento = i;
      await admin.query("SELECT dev.revocar_sesion($1)", [r2.sid]);        // la sesión muere durante la unidad 2
      return op(c, i, [f1]);
    })).rejects.toBeTruthy();
    expect(await resultado(intento)).toBeUndefined();                        // sin resultado: huérfano visible
    expect((await admin.query("SELECT 1 FROM app.intento_operacion WHERE id = $1", [intento])).rowCount).toBe(1);
    expect((await admin.query("SELECT count(*)::int AS n FROM app.intento_operacion i WHERE i.id = $1 AND NOT EXISTS (SELECT 1 FROM app.resultado_intento r WHERE r.intento_id = i.id)", [intento])).rows[0].n).toBe(1);
  });

  it("dos ejecuciones simultáneas del MISMO intento: exactamente una prospera", async () => {
    const r3 = await reclamosDe("dueno_pa");
    const intento = await bd.conIdentidad(r3, async (c) => (await c.query<{ i: string }>("SELECT app.iniciar_intento('partido.ajustar', $1, $2) AS i", [torneo, huellaSolicitud("partido.ajustar", torneo, { c: 1 })])).rows[0]!.i);
    const n0 = await cuenta();
    const intentar = () => bd.conIdentidad(r3, (c) => op(c, intento, [f2])).then(() => "ok", (e: { message?: string }) => e.message ?? "error");
    const rs = await Promise.all([intentar(), intentar()]);
    expect(rs.filter((x) => x === "ok")).toHaveLength(1);
    expect(rs.filter((x) => x === "intento_invalido")).toHaveLength(1);
    expect(await cuenta()).toBe(n0 + 1);
  });

  it("la huella es canónica (orden de claves) y no contiene datos personales", () => {
    expect(canonico({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe('{"a":[2,{"c":2,"d":1}],"b":1}');
    expect(huellaSolicitud("partido.ajustar", "t", { a: 1, b: 2 }).equals(huellaSolicitud("partido.ajustar", "t", { b: 2, a: 1 }))).toBe(true);
    expect(huellaSolicitud("partido.ajustar", "t", { a: 1 }).length).toBe(32);
  });
});
